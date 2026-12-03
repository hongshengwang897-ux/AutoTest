/**
 * AutoTest 改造 — 旧数据迁移执行器
 *
 * 可重复（按 source_table/source_id 幂等跳过）、可回滚（按迁移来源清理）。
 * 逐表把旧表行映射为新模型行（映射逻辑见 routes/migrate-core.ts），
 * 每行回填 project_id=''、source_id、source_table，结束把批次号写入 settings。
 */
import type { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { join, basename } from "node:path";
import { createId, now } from "./data/db-util.js";
import {
  oldApiCaseToInterface,
  oldApiCaseToValidators,
  oldStepsToUiSteps,
  oldElementToUiElement,
} from "./routes/migrate-core.js";

/** 迁移涉及的目标表（回滚时统一清理由迁移引入的行） */
const TARGET_TABLES = [
  "api_interfaces",
  "api_testcases",
  "api_testcase_steps",
  "api_reports",
  "api_report_details",
  "ui_testcases",
  "ui_page_steps",
  "ui_case_step_details",
  "ui_elements",
  "api_env_variables",
] as const;

export interface MigrationCounts {
  apiInterfaces: number;
  apiTestcases: number;
  apiTestcaseSteps: number;
  apiReports: number;
  apiReportDetails: number;
  uiTestcases: number;
  uiPageSteps: number;
  uiCaseStepDetails: number;
  uiElements: number;
  apiEnvVariables: number;
}

export interface MigrationResult {
  counts: MigrationCounts;
  batchId: string;
}

// ---- 列白名单缓存：表名 → 合法列名集合 ----
const columnCache = new Map<string, Set<string>>();

function tableColumns(db: DatabaseSync, table: string): Set<string> {
  let cols = columnCache.get(table);
  if (!cols) {
    cols = new Set(
      (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name),
    );
    columnCache.set(table, cols);
  }
  return cols;
}

function parseJson<T>(raw: any, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw !== "string") return raw as unknown as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * 按列白名单插入一行。跳过目标表不存在的列；
 * inserted=false 表示 source_table/source_id 已存在（幂等跳过）。
 */
function insertRow(
  db: DatabaseSync,
  table: string,
  data: Record<string, any>,
  sourceTable: string,
  sourceId: string,
): boolean {
  const existing = db
    .prepare(`SELECT id FROM ${table} WHERE source_table=? AND source_id=?`)
    .get(sourceTable, sourceId);
  if (existing) return false;

  const allowed = tableColumns(db, table);
  // 回填迁移来源标记：幂等查重与回滚都依赖 source_table/source_id
  const row: Record<string, any> = {
    id: createId(),
    created_at: now(),
    updated_at: now(),
    source_table: sourceTable,
    source_id: sourceId,
    ...data,
  };
  const keys = Object.keys(row).filter((k) => allowed.has(k));
  if (keys.length === 0) return false;
  // node:sqlite 无法绑定 undefined，统一降级为 null
  const values = keys.map((k) => (row[k] === undefined ? null : row[k]));
  const sql = `INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`;
  db.prepare(sql).run(...values);
  return true;
}

function countFor(db: DatabaseSync, table: string): number {
  return (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
}

/** 迁移执行上下文：数据库连接 + 每行公共回填字段（project_id 固定为空串） */
interface MigrationCtx {
  db: DatabaseSync;
  base: { project_id: string };
}

/** 迁移上下文 */
function makeCtx(db: DatabaseSync): MigrationCtx {
  return { db, base: { project_id: "" } };
}

// ── api_cases → api_interfaces ──
function insertApiInterfaceFromCase(ctx: MigrationCtx, srcId: string, iface: ReturnType<typeof oldApiCaseToInterface>): boolean {
  return insertRow(ctx.db, "api_interfaces", {
    ...ctx.base,
    source_id: srcId,
    source_table: "api_cases",
    module_id: "",
    name: iface.name,
    type: "http",
    method: iface.method,
    url: iface.url,
    headers: JSON.stringify(iface.headers),
    params: JSON.stringify(iface.params),
    path_params: "[]",
    body: JSON.stringify({ raw: iface.body }),
  }, "api_cases", srcId);
}

// ── api_cases → api_testcases ──
function insertApiTestcaseFromCase(ctx: MigrationCtx, srcId: string, old: Record<string, any>): boolean {
  return insertRow(ctx.db, "api_testcases", {
    ...ctx.base,
    source_id: srcId,
    source_table: "api_cases",
    group_id: old.group_name || "",
    name: old.name ?? "",
    description: old.description ?? "",
    priority: "P2",
    config: "{}",
    tags: "[]",
  }, "api_cases", srcId);
}

// ── api_cases → api_testcase_steps（步骤引用同源的接口定义与用例，按 source 回查 id） ──
function insertApiTestcaseStepFromCase(
  ctx: MigrationCtx,
  srcId: string,
  old: Record<string, any>,
  iface: ReturnType<typeof oldApiCaseToInterface>,
  validators: any,
): boolean {
  const ifaceId = (ctx.db.prepare("SELECT id FROM api_interfaces WHERE source_table='api_cases' AND source_id=?").get(srcId) as any)?.id ?? "";
  const tcId = (ctx.db.prepare("SELECT id FROM api_testcases WHERE source_table='api_cases' AND source_id=?").get(srcId) as any)?.id ?? "";
  const interfaceData = {
    method: iface.method,
    url: iface.url,
    headers: iface.headers,
    params: iface.params,
    body: { raw: iface.body },
    validators,
  };
  return insertRow(ctx.db, "api_testcase_steps", {
    ...ctx.base,
    source_id: srcId,
    source_table: "api_cases",
    testcase_id: tcId,
    step_order: 0,
    name: old.name ?? "",
    interface_data: JSON.stringify(interfaceData),
    config: "{}",
    origin_interface_id: ifaceId,
    sync_fields: "[]",
    last_sync_time: "",
  }, "api_cases", srcId);
}

/** 迁移单条 api_cases 行：接口 + 用例 + 步骤 */
function migrateApiCaseRow(ctx: MigrationCtx, counts: MigrationCounts, old: Record<string, any>): void {
  const srcId = String(old.id);
  const iface = oldApiCaseToInterface(old as any);
  if (insertApiInterfaceFromCase(ctx, srcId, iface)) counts.apiInterfaces++;
  const validators = oldApiCaseToValidators(parseJson<any[]>(old.assertions, []));
  if (insertApiTestcaseFromCase(ctx, srcId, old)) counts.apiTestcases++;
  if (insertApiTestcaseStepFromCase(ctx, srcId, old, iface, validators)) counts.apiTestcaseSteps++;
}

/** api_cases → api_interfaces + api_testcases + api_testcase_steps */
function migrateApiCases(ctx: MigrationCtx, counts: MigrationCounts): void {
  const apiCases = ctx.db.prepare("SELECT * FROM api_cases").all() as Record<string, any>[];
  for (const old of apiCases) migrateApiCaseRow(ctx, counts, old);
}

// ── api_executions → api_reports ──
function insertApiReportFromExecution(ctx: MigrationCtx, srcId: string, exec: Record<string, any>): boolean {
  return insertRow(ctx.db, "api_reports", {
    ...ctx.base,
    source_id: srcId,
    source_table: "api_executions",
    name: exec.case_name ?? "",
    status: exec.status ?? "success",
    total_count: 1,
    passed_count: (exec.status ?? "") === "success" ? 1 : 0,
    failed_count: (exec.status ?? "") === "success" ? 0 : 1,
    duration: Number(exec.duration) || 0,
    start_time: exec.created_at ?? "",
    end_time: exec.ended_at ?? exec.created_at ?? "",
    summary: "{}",
    testcase_id: exec.case_id ?? "",
    environment_id: "",
  }, "api_executions", srcId);
}

// ── api_executions → api_report_details ──
function insertApiReportDetailFromExecution(ctx: MigrationCtx, srcId: string, exec: Record<string, any>): boolean {
  const reportId = (ctx.db.prepare("SELECT id FROM api_reports WHERE source_table='api_executions' AND source_id=?").get(srcId) as any)?.id ?? "";
  return insertRow(ctx.db, "api_report_details", {
    ...ctx.base,
    source_id: srcId,
    source_table: "api_executions",
    report_id: reportId,
    step_id: "",
    success: (exec.status ?? "") === "success" ? 1 : 0,
    elapsed: Number(exec.duration) || 0,
    request: JSON.stringify({
      method: exec.method ?? "",
      url: exec.url ?? "",
      headers: parseJson<any>(exec.request_headers, {}),
      body: parseJson<any>(exec.request_body, null),
    }),
    response: JSON.stringify({
      status: Number(exec.status_code) || 0,
      headers: parseJson<any>(exec.response_headers, {}),
      body: parseJson<any>(exec.response_body, null),
    }),
    validators: JSON.stringify(parseJson<any[]>(exec.assertion_results, [])),
    extracted_variables: "{}",
    attachment: "",
  }, "api_executions", srcId);
}

/** 迁移单条 api_executions 行：报告 + 报告明细 */
function migrateApiExecutionRow(ctx: MigrationCtx, counts: MigrationCounts, exec: Record<string, any>): void {
  const srcId = String(exec.id);
  if (insertApiReportFromExecution(ctx, srcId, exec)) counts.apiReports++;
  if (insertApiReportDetailFromExecution(ctx, srcId, exec)) counts.apiReportDetails++;
}

/** api_executions → api_reports + api_report_details */
function migrateApiExecutions(ctx: MigrationCtx, counts: MigrationCounts): void {
  const apiExecs = ctx.db.prepare("SELECT * FROM api_executions").all() as Record<string, any>[];
  for (const exec of apiExecs) migrateApiExecutionRow(ctx, counts, exec);
}

// ── cases → ui_testcases ──
function insertUiTestcaseFromCase(ctx: MigrationCtx, srcId: string, old: Record<string, any>): boolean {
  return insertRow(ctx.db, "ui_testcases", {
    ...ctx.base,
    source_id: srcId,
    source_table: "cases",
    module_id: "",
    env_config_id: "",
    name: old.name ?? "",
    description: old.description ?? "",
    level: "P2",
    status: old.status ?? "draft",
    front_custom: "{}",
    front_sql: "{}",
    posterior_sql: "{}",
    parametrize: "[]",
    case_flow: "",
    file_ids: "[]",
  }, "cases", srcId);
}

// ── cases → ui_page_steps ──
function insertUiPageStepFromCase(ctx: MigrationCtx, srcId: string, old: Record<string, any>): boolean {
  return insertRow(ctx.db, "ui_page_steps", {
    ...ctx.base,
    source_id: srcId,
    source_table: "cases",
    page_id: "",
    module_id: "",
    name: old.name ?? "",
    description: old.description ?? "",
    run_flow: "",
    flow_data: "{}",
    auth_state_id: "",
    file_ids: "[]",
    status: 0,
  }, "cases", srcId);
}

// ── cases → ui_case_step_details（每个步骤一行，source_id 用 `行id#步骤序号`） ──
function insertUiCaseStepDetailRows(
  ctx: MigrationCtx,
  counts: MigrationCounts,
  srcId: string,
  tcId: string,
  pageStepId: string,
  steps: any[],
): void {
  steps.forEach((step, index) => {
    if (insertRow(ctx.db, "ui_case_step_details", {
      ...ctx.base,
      source_id: `${srcId}#${index}`,
      source_table: "cases",
      test_case_id: tcId,
      page_step_id: pageStepId,
      case_sort: index,
      case_data: JSON.stringify(step),
      case_cache_data: "{}",
      case_cache_ass: "{}",
      switch_step_open_url: "",
      error_retry: 0,
      status: "pending",
      error_message: "",
      result_data: "{}",
    }, "cases", `${srcId}#${index}`)) counts.uiCaseStepDetails++;
  });
}

/** 迁移单条 cases 行：UI 用例 + 页面步骤 + 步骤明细 */
function migrateUiCaseRow(ctx: MigrationCtx, counts: MigrationCounts, old: Record<string, any>): void {
  const srcId = String(old.id);
  if (insertUiTestcaseFromCase(ctx, srcId, old)) counts.uiTestcases++;
  if (insertUiPageStepFromCase(ctx, srcId, old)) counts.uiPageSteps++;
  const tcId = (ctx.db.prepare("SELECT id FROM ui_testcases WHERE source_table='cases' AND source_id=?").get(srcId) as any)?.id ?? "";
  const pageStepId = (ctx.db.prepare("SELECT id FROM ui_page_steps WHERE source_table='cases' AND source_id=?").get(srcId) as any)?.id ?? "";
  const steps = oldStepsToUiSteps(parseJson<any[]>(old.steps_json, []));
  insertUiCaseStepDetailRows(ctx, counts, srcId, tcId, pageStepId, steps);
}

/** cases → ui_testcases + ui_page_steps + ui_case_step_details */
function migrateUiCases(ctx: MigrationCtx, counts: MigrationCounts): void {
  const uiCases = ctx.db.prepare("SELECT * FROM cases").all() as Record<string, any>[];
  for (const old of uiCases) migrateUiCaseRow(ctx, counts, old);
}

/** 迁移单条 elements 行 → ui_elements */
function migrateElementRow(ctx: MigrationCtx, counts: MigrationCounts, old: Record<string, any>): void {
  const srcId = String(old.id);
  const loc = oldElementToUiElement(old as any);
  if (insertRow(ctx.db, "ui_elements", {
    ...ctx.base,
    source_id: srcId,
    source_table: "elements",
    page_id: old.page || "",
    name: old.name ?? "",
    locator_type: loc.locatorType,
    locator_value: loc.locatorValue,
    locator_index: 0,
    backup_1_type: "",
    backup_1_value: "",
    backup_1_index: 0,
    backup_2_type: "",
    backup_2_value: "",
    backup_2_index: 0,
    wait_time: 0,
    is_iframe: 0,
    iframe_locator: "",
    description: old.description ?? "",
  }, "elements", srcId)) counts.uiElements++;
}

/** elements → ui_elements */
function migrateElements(ctx: MigrationCtx, counts: MigrationCounts): void {
  const elements = ctx.db.prepare("SELECT * FROM elements").all() as Record<string, any>[];
  for (const old of elements) migrateElementRow(ctx, counts, old);
}

/** 迁移单条 environments 行 → api_env_variables（每个变量 key 一行，source_id 用 `环境id#变量名`） */
function migrateEnvironmentRow(ctx: MigrationCtx, counts: MigrationCounts, env: Record<string, any>): void {
  const vars = parseJson<Record<string, any>>(env.variables, {});
  for (const [name, value] of Object.entries(vars)) {
    const srcId = `${env.id}#${name}`;
    if (insertRow(ctx.db, "api_env_variables", {
      ...ctx.base,
      source_id: srcId,
      source_table: "environments",
      environment_id: String(env.id),
      name,
      value: String(value ?? ""),
      type: "string",
      description: "",
      is_sensitive: 0,
    }, "environments", srcId)) counts.apiEnvVariables++;
  }
}

/** environments.variables → api_env_variables */
function migrateEnvironments(ctx: MigrationCtx, counts: MigrationCounts): void {
  const envs = ctx.db.prepare("SELECT * FROM environments").all() as Record<string, any>[];
  for (const env of envs) migrateEnvironmentRow(ctx, counts, env);
}

/** 逐表迁移：把旧表数据映射进新模型表，返回各类新增行数 */
export function runMigration(db: DatabaseSync): MigrationResult {
  const batchId = `mig_${Date.now()}`;
  const counts: MigrationCounts = {
    apiInterfaces: 0,
    apiTestcases: 0,
    apiTestcaseSteps: 0,
    apiReports: 0,
    apiReportDetails: 0,
    uiTestcases: 0,
    uiPageSteps: 0,
    uiCaseStepDetails: 0,
    uiElements: 0,
    apiEnvVariables: 0,
  };
  const ctx = makeCtx(db);

  migrateApiCases(ctx, counts);
  migrateApiExecutions(ctx, counts);
  migrateUiCases(ctx, counts);
  migrateElements(ctx, counts);
  migrateEnvironments(ctx, counts);

  db.prepare("INSERT OR REPLACE INTO settings (key,value) VALUES ('autotest.migrate.batch',?)").run(batchId);
  return { counts, batchId };
}

/** 回滚：清理迁移引入的行（source_table/source_id 均非空），并清除批次设置 */
export function rollbackMigration(db: DatabaseSync, batchId: string): void {
  void batchId; // 批次号仅用于审计；清理按迁移来源标记，不影响手工新建行
  for (const table of TARGET_TABLES) {
    db.prepare(`DELETE FROM ${table} WHERE source_table<>'' AND source_id<>''`).run();
  }
  db.prepare("DELETE FROM settings WHERE key='autotest.migrate.batch'").run();
}

/** 把目录下的 *.json 认证态文件导入 ui_auth_states（name=文件名去 .json，幂等） */
export function migrateAuthStateFiles(db: DatabaseSync, dir: string): void {
  let files: string[] = [];
  try {
    files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  } catch {
    return;
  }
  for (const file of files) {
    const name = file.slice(0, -".json".length);
    let text: string;
    try {
      text = readFileSync(join(dir, file), "utf8");
    } catch {
      continue;
    }
    insertRow(db, "ui_auth_states", {
      project_id: "",
      env_config_id: "",
      name,
      state_json: text,
      is_active: 1,
      description: "",
    }, "auth-state-file", name);
  }
}

// ---- CLI 入口：node dist/migrate-autotest.js ----
if (process.argv[1] && import.meta.url.endsWith(basename(process.argv[1]))) {
  import("./data/db.js").then(({ getDb }) => {
    const result = runMigration(getDb());
    console.log("migration done", JSON.stringify(result.counts));
  });
}
