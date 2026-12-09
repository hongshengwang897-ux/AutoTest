/**
 * AutoTest API 自动化 — 任务套件、执行与报告
 * 执行复用现有 api-test-runner.ts 的 runApiTest，不重写 HTTP/断言逻辑。
 */
import type { DatabaseSync } from "node:sqlite";
import { createId, now } from "../data/db-util.js";
import { runApiTest, type ApiTestDefinition, type ApiAssertion } from "../api-test-runner.js";
// FIX-B10 套件执行终态推送告警：复用 alert-delivery（与 api-collection-runner 同一通道/签名）
import { deliverExecutionAlerts } from "../alert-delivery.js";
import { createCaseStore } from "./autotest-cases.js";

/** 安全触发 fire-and-forget 异步任务：任何异常只记日志，避免 unhandledRejection 崩溃进程（与 api-collection-runner 同模式） */
function safeVoid(promise: Promise<unknown>, label: string): void {
  promise.catch((error) => {
    console.error(`[${label}]`, error instanceof Error ? (error.stack || error.message) : error);
  });
}

/** 把 AutoTest 步骤快照 interface_data 转为既有 runner 的 ApiTestDefinition */
export function toApiTestDefinition(step: { name?: string; interfaceData?: any }): ApiTestDefinition {
  const data = step.interfaceData || {};
  const assertions: ApiAssertion[] = (data.validators || []).map((v: any): ApiAssertion | null => {
    if (!v || typeof v !== "object") return null;
    // AutoTest 风格：[{"eq": ["status_code", 200]}]；兼容旧 {source,operator,expected} 与 {check,expect,comparator}
    if (v.eq && Array.isArray(v.eq)) {
      const [target, expected] = v.eq;
      if (String(target) === "status_code" || String(target) === "status") {
        return { source: "status", operator: "equals", expected: String(expected) };
      }
      return { source: "json", operator: "equals", target: String(target), expected: String(expected) };
    }
    if (v.source && v.operator) return v as ApiAssertion;
    if (v.check && v.expect) {
      const t = String(v.check);
      return {
        source: t === "status_code" || t === "status" ? "status" : "json",
        operator: mapComparator(v.comparator || v.assert || "equals") as ApiAssertion["operator"],
        target: t === "status_code" || t === "status" ? undefined : t,
        expected: String(v.expect),
      };
    }
    return null;
  }).filter(Boolean) as ApiAssertion[];

  // 提取规则：extract 为 {variable: path}，extract_meta 可选 source
  const extract = data.extract && typeof data.extract === "object" ? data.extract : {};
  const extractMeta = data.extract_meta && typeof data.extract_meta === "object" ? data.extract_meta : {};

  return {
    name: step.name || "AutoTest 步骤",
    method: String(data.method || "GET").toUpperCase(),
    url: String(data.url || ""),
    headers: Array.isArray(data.headers) ? data.headers : [],
    queryParams: Array.isArray(data.params) ? data.params : [],
    pathParams: Array.isArray(data.pathParams) ? data.pathParams : [],
    bodyType: data.body && typeof data.body === "object" ? "json" : "none",
    body: typeof data.body === "string" ? data.body : data.body ? JSON.stringify(data.body) : "",
    variables: data.variables && typeof data.variables === "object" ? data.variables : {},
    assertions: assertions.length ? assertions : [{ source: "status", operator: "equals", expected: "200" }],
    environmentId: data.environmentId || "",
    setupHooks: Array.isArray(data.setupHooks) ? data.setupHooks : [],
    teardownHooks: Array.isArray(data.teardownHooks) ? data.teardownHooks : [],
    extractions: Object.entries(extract).map(([variable, path]) => ({ variable, path: String(path), scope: "case" })),
    extractMeta,
  };
}

/** 比较器映射：httprunner/AutoTest 名称 → 本地 AssertionOperator（含 18 种别名） */
function mapComparator(comparator: string): string {
  const map: Record<string, string> = {
    eq: "equals", ne: "not_equals", contains: "contains",
    gt: "greater_than", ge: "gte", gte: "gte", lt: "less_than", le: "lte", lte: "lte",
    regex_match: "regex_match", type_match: "type_match",
    startswith: "startswith", endswith: "endswith", str_eq: "str_eq",
    length_equal: "length_equal", length_greater_than: "length_greater_than",
    length_less_than: "length_less_than", length_greater_or_equals: "length_greater_or_equals",
    length_less_or_equals: "length_less_or_equals",
  };
  return map[String(comparator).toLowerCase()] || String(comparator).toLowerCase();
}

export function shouldStop(failFast: boolean, status: string): boolean {
  return failFast && status !== "success";
}

function parseJson<T>(raw: any, fallback: T): T {
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw !== "string") return raw as T;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

function insert(db: DatabaseSync, table: string, row: Record<string, any>): string {
  const allowed = new Set((db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name));
  const ts = now();
  const full: Record<string, any> = { id: createId(), created_at: ts, updated_at: ts, ...row };
  const keys = Object.keys(full).filter((k) => allowed.has(k));
  db.prepare(`INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`)
    .run(...keys.map((k) => full[k]));
  return full.id;
}

function suiteApi(row: Record<string, any>) {
  return {
    id: row.id, projectId: row.project_id || "", name: row.name || "",
    description: row.description || "", failFast: !!row.fail_fast, priority: row.priority || "P2",
  };
}

function reportApi(row: Record<string, any>) {
  return {
    id: row.id, projectId: row.project_id || "", name: row.name || "", status: row.status || "success",
    totalCount: Number(row.total_count) || 0, passedCount: Number(row.passed_count) || 0,
    failedCount: Number(row.failed_count) || 0, duration: Number(row.duration) || 0,
    startTime: row.start_time || "", summary: parseJson(row.summary, {}), testcaseId: row.testcase_id || "",
    environmentId: row.environment_id || "",
  };
}

// ── 套件 ──
function createSuite(db: DatabaseSync, projectId: string, data: Record<string, any>) {
  const id = insert(db, "api_task_suites", {
    project_id: projectId, name: data.name || "未命名任务", description: data.description || "",
    fail_fast: data.failFast ? 1 : 0, priority: data.priority || "P2",
  });
  return suiteApi(db.prepare("SELECT * FROM api_task_suites WHERE id=?").get(id) as Record<string, any>);
}

function listSuites(db: DatabaseSync, projectId: string) {
  return (db.prepare("SELECT * FROM api_task_suites WHERE project_id=? ORDER BY created_at DESC").all(projectId) as Record<string, any>[]).map(suiteApi);
}

function addSuiteCase(db: DatabaseSync, projectId: string, suiteId: string, caseType: "scenario" | "interface", caseId: string) {
  // FIX-B11 服务端拦截：用例必须存在且属于同项目。
  // 抛出的错误带 status=400，由 Express 全局错误中间件（index.ts）按 400 + { error: message } 返回
  const caseTable = caseType === "scenario" ? "api_testcases" : "api_interface_cases";
  const exists = db.prepare(`SELECT id FROM ${caseTable} WHERE id=? AND project_id=?`).get(caseId, projectId);
  if (!exists) {
    const err = new Error("用例不存在") as Error & { status?: number };
    err.status = 400;
    throw err;
  }
  // FIX-B11 防重复：同套件下同类型同 caseId 只允许一条关联，重复添加返回 400「该用例已在套件中」
  const caseColumn = caseType === "scenario" ? "testcase_id" : "interface_case_id";
  const dup = db.prepare(
    `SELECT COUNT(*) AS n FROM api_task_suite_cases WHERE suite_id=? AND project_id=? AND case_type=? AND ${caseColumn}=?`,
  ).get(suiteId, projectId, caseType, caseId) as { n: number };
  if (dup.n > 0) {
    const err = new Error("该用例已在套件中") as Error & { status?: number };
    err.status = 400;
    throw err;
  }
  const count = (db.prepare("SELECT COUNT(*) AS n FROM api_task_suite_cases WHERE suite_id=?").get(suiteId) as { n: number }).n;
  const id = insert(db, "api_task_suite_cases", {
    project_id: projectId, suite_id: suiteId, case_type: caseType,
    testcase_id: caseType === "scenario" ? caseId : "",
    interface_case_id: caseType === "interface" ? caseId : "",
    step_order: count,
  });
  return id;
}

function listSuiteCases(db: DatabaseSync, projectId: string, suiteId: string) {
  return (db.prepare("SELECT * FROM api_task_suite_cases WHERE suite_id=? AND project_id=? ORDER BY step_order ASC").all(suiteId, projectId) as Record<string, any>[]).map((r) => ({
    id: r.id, caseType: r.case_type, testcaseId: r.testcase_id || "", interfaceCaseId: r.interface_case_id || "", stepOrder: Number(r.step_order) || 0,
  }));
}

// ── 执行（逐个步骤调用既有 runner） ──
async function runSuite(db: DatabaseSync, projectId: string, suiteId: string, environmentId: string) {
  const suite = db.prepare("SELECT * FROM api_task_suites WHERE id=? AND project_id=?").get(suiteId, projectId) as Record<string, any> | undefined;
  if (!suite) throw new Error("任务套件不存在");
  const caseStore = createCaseStore(db);
  const suiteCases = listSuiteCases(db, projectId, suiteId);
  const executionId = insert(db, "api_task_executions", {
    project_id: projectId, suite_id: suiteId, status: "running", environment_id: environmentId,
    start_time: now(), total_count: suiteCases.length,
  });
  let passed = 0, failed = 0, errored = 0;
  const details: any[] = [];
  // FIX-B9 组装出的可执行步骤总数：全部用例步骤为空（无任何可执行步骤）时终态不记 success
  let assembledSteps = 0;
  // FIX-B2 跨步骤变量池：上一步提取的变量带入下一步（步骤自带变量优先级更高）
  let carriedVars: Record<string, string> = {};

  for (const sc of suiteCases) {
    const steps = sc.caseType === "scenario"
      ? caseStore.listScenarioSteps(projectId, sc.testcaseId)
      : caseStore.listInterfaceSteps(projectId, sc.interfaceCaseId);
    assembledSteps += steps.length;
    for (const step of steps) {
      const def = toApiTestDefinition(step);
      // FIX-B2 非空 id 选择说明：已读 api-test-runner.ts runExtractions（约 325-328 行）确认，
      // case 作用域写回会先 get("api_cases", caseId)，查不到该行就 continue——
      // "suite-step-*" 不会命中 api_cases 行，写回安全跳过、不会产生额外落库污染；
      // 因此按方案一设置非空 id（同时让 api_executions 的 case_id 可溯源到具体步骤）。
      // 跨步骤变量实际传递不依赖写回，由下方 carriedVars 直接消费返回的提取结果完成。
      def.id = `suite-step-${step.id}`;
      // FIX-B2 下一步构造 def 时：步骤自带变量优先，其次上一步提取的变量
      def.variables = { ...carriedVars, ...(def.variables || {}) };
      // FIX-B3 套件绑定环境只作兜底：不再无条件覆盖步骤自带环境
      def.environmentId = environmentId || def.environmentId || "";
      let result: any;
      try {
        result = await runApiTest(def);
      } catch (err: any) {
        result = { status: "error", errorMessage: err?.message || "执行异常", responseBody: "", assertionResults: [] };
      }
      const status = result.status === "success" ? "success" : result.status === "failed" ? "failed" : "error";
      if (status === "success") passed += 1; else if (status === "failed") failed += 1; else errored += 1;
      insert(db, "api_task_case_results", {
        project_id: projectId, execution_id: executionId, case_type: sc.caseType,
        case_id: sc.caseType === "scenario" ? sc.testcaseId : sc.interfaceCaseId,
        status, start_time: now(), end_time: now(),
        error_message: result.errorMessage ?? result.error_message ?? "", // FIX-B1 两种键名兼容读取
      });
      // FIX-B1 runApiTest 返回 snake_case（response_body/status_code/assertion_results/extracted_variables/
      // error_message），组装明细按两种键名兼容读取，否则全部 undefined 导致报告明细恒空
      details.push({
        stepId: step.id, stepName: step.name, status,
        // FIX-G-URL：request.url 存渲染后的最终请求地址（runner 返回 request_url 为模板渲染结果）——
        // 此前存原始模板 URL（含 {{var}}），排障时看不到实际发出的地址；附 stepName/status 便于前端展示
        request: {
          method: def.method,
          url: result.request_url ?? result.requestUrl ?? def.url,
          headers: def.headers, body: def.body,
          stepName: step.name, stepStatus: status,
        },
        response: { body: result.response_body ?? "", statusCode: result.statusCode ?? result.status_code ?? null },
        validators: result.assertionResults ?? result.assertion_results ?? [],
        extractedVariables: result.extractedVariables ?? result.extracted_variables ?? {},
      });
      // FIX-B2 每步执行后把提取到的变量并入变量池，供下一步渲染请求/断言
      carriedVars = { ...carriedVars, ...(result.extractedVariables ?? result.extracted_variables ?? {}) };
      if (shouldStop(!!suite.fail_fast, status)) break;
    }
    if (suite.fail_fast && (failed > 0 || errored > 0)) break;
  }

  const endedAt = now();
  const startedAt = db.prepare("SELECT start_time FROM api_task_executions WHERE id=?").get(executionId) as { start_time?: string } | undefined;
  const duration = startedAt?.start_time ? Math.max(0, Date.parse(endedAt) - Date.parse(String(startedAt.start_time))) : 0;
  // FIX-B9 空套件（全部用例步骤为空）时终态记 failed，不再记 success，并写明原因
  const emptySuite = assembledSteps === 0;
  const emptyMessage = "套件内没有可执行步骤（用例可能已被删除）";
  const finalStatus = failed + errored > 0 || emptySuite ? "failed" : "success";
  db.prepare("UPDATE api_task_executions SET status=?, success_count=?, fail_count=?, error_count=?, end_time=? WHERE id=?")
    .run(finalStatus, passed, failed, errored, endedAt, executionId);
  const summary: Record<string, unknown> = { executionId, suiteId };
  if (emptySuite) summary.message = emptyMessage; // FIX-B9 空套件原因写入报告汇总
  const reportId = insert(db, "api_reports", {
    project_id: projectId, name: suite.name, status: finalStatus,
    total_count: passed + failed + errored, passed_count: passed, failed_count: failed + errored,
    duration, start_time: String(startedAt?.start_time || endedAt), summary: JSON.stringify(summary),
  });
  for (const d of details) {
    insert(db, "api_report_details", {
      project_id: projectId, report_id: reportId, step_id: d.stepId, success: d.status === "success" ? 1 : 0,
      elapsed: 0, request: JSON.stringify(d.request), response: JSON.stringify(d.response),
      validators: JSON.stringify(d.validators), extracted_variables: JSON.stringify(d.extractedVariables),
    });
  }
  // FIX-B10 套件终态推送执行告警（module=api）：counts 传总用例/通过/失败，耗时与报告 id 放入说明文案；
  // 无失败且用户未勾选 completed 级别时由 deliverExecutionAlerts 内部自然过滤，照实传即可
  safeVoid(deliverExecutionAlerts(
    "api",
    suite.name,
    finalStatus,
    emptySuite
      ? emptyMessage
      : finalStatus === "failed"
        ? `失败 ${failed + errored} 步，耗时 ${duration}ms，报告 ${reportId}`
        : `耗时 ${duration}ms，报告 ${reportId}`,
    { total: passed + failed + errored, pass: passed, fail: failed + errored },
  ), "Alert");
  return {
    executionId, reportId, status: finalStatus,
    total: passed + failed + errored, passed, failed: failed + errored,
    // FIX-B9 空套件时随返回值带出 message/error 说明，供前端提示
    ...(emptySuite ? { message: emptyMessage, error: emptyMessage } : {}),
  };
}

// ── 报告 ──
function listReports(db: DatabaseSync, projectId: string) {
  return (db.prepare("SELECT * FROM api_reports WHERE project_id=? ORDER BY created_at DESC").all(projectId) as Record<string, any>[]).map(reportApi);
}

/** 删除套件（连带套件用例关联）；一律限定项目，projectId 由路由层强制校验。 */
function removeSuite(db: DatabaseSync, projectId: string, id: string): boolean {
  db.prepare("DELETE FROM api_task_suite_cases WHERE suite_id=? AND project_id=?").run(id, projectId);
  const result = db.prepare("DELETE FROM api_task_suites WHERE id=? AND project_id=?").run(id, projectId);
  return result.changes > 0;
}

/** 从套件移除一条用例关联（按关联行 id）；限定项目与套件，防跨套件/跨项目误删。 */
function removeSuiteCase(db: DatabaseSync, projectId: string, suiteId: string, rowId: string): boolean {
  const result = db.prepare("DELETE FROM api_task_suite_cases WHERE id=? AND suite_id=? AND project_id=?").run(rowId, suiteId, projectId);
  return result.changes > 0;
}

function getReport(db: DatabaseSync, projectId: string, id: string) {
  const row = db.prepare("SELECT * FROM api_reports WHERE id=? AND project_id=?").get(id, projectId) as Record<string, any> | undefined;
  if (!row) return null;
  const details = (db.prepare("SELECT * FROM api_report_details WHERE report_id=? ORDER BY created_at ASC").all(id) as Record<string, any>[]).map((r) => ({
    id: r.id, stepId: r.step_id || "", success: !!r.success,
    request: parseJson(r.request, {}), response: parseJson(r.response, {}),
    validators: parseJson(r.validators, []), extractedVariables: parseJson(r.extracted_variables, {}),
  }));
  return { ...reportApi(row), details };
}

export function createTaskStore(db: DatabaseSync) {
  return {
    // ── 套件 ──
    createSuite: (projectId: string, data: Record<string, any>) => createSuite(db, projectId, data),
    listSuites: (projectId: string) => listSuites(db, projectId),
    addSuiteCase: (projectId: string, suiteId: string, caseType: "scenario" | "interface", caseId: string) => addSuiteCase(db, projectId, suiteId, caseType, caseId),
    listSuiteCases: (projectId: string, suiteId: string) => listSuiteCases(db, projectId, suiteId),
    removeSuite: (projectId: string, id: string) => removeSuite(db, projectId, id),
    removeSuiteCase: (projectId: string, suiteId: string, rowId: string) => removeSuiteCase(db, projectId, suiteId, rowId),
    // ── 执行 ──
    runSuite: async (projectId: string, suiteId: string, environmentId: string) => runSuite(db, projectId, suiteId, environmentId),
    // ── 报告 ──
    listReports: (projectId: string) => listReports(db, projectId),
    getReport: (projectId: string, id: string) => getReport(db, projectId, id),
  };
}
