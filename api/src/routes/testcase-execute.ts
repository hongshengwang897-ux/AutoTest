/**
 * 测试用例执行 — 功能用例的三种执行模式（对齐 WHartTest ExecuteTestCaseModal）
 *
 * - hybrid（智能双模）：先执行绑定的 UI 自动化用例（M2 执行器，零 Token 秒级）；
 *   失败后 AI 测试工程师介入诊断（LLM 分析失败步骤给出原因与修复建议）。
 * - script_only（仅脚本）：只执行绑定的 UI 自动化用例，失败不调用 AI。
 * - ai_only（纯 AI 探索）：LLM 依据功能用例的步骤描述生成结构化 UI 步骤
 *   （页面 + 元素 + 步骤明细）并执行；可选「执行完成后生成并绑定 UI 自动化用例」。
 *
 * 本地适配说明：WHartTest 的 ai_only 由 LangGraph Agent 驱动浏览器逐步探索；
 * 本地技术栈无 Agent 运行时，等价实现为「LLM 生成结构化步骤 → M2 执行器执行」，
 * 执行链路/执行记录与 hybrid、script_only 完全一致。
 */
import { Router } from "express";
import type { DatabaseSync } from "node:sqlite";
import { createEntityStore } from "./autotest-api-store.js";
import { createId, now } from "../data/db-util.js";
import { startUiCaseExecution, type UiCaseRunOptions } from "./autotest-ui-executor.js";
import { chatComplete, buildChatMessages } from "../ai/llm-client.js";
import { parseModelJson } from "./ai-orchestrator.js";

type Row = Record<string, any>;
type Pid = (req: any) => string;

export type ExecutionMode = "hybrid" | "script_only" | "ai_only";
const EXECUTION_MODES: ExecutionMode[] = ["hybrid", "script_only", "ai_only"];

/** AI 生成步骤的允许操作键（与 ui-step-mapping 的 PAGE/ELEMENT/ASSERT 集合一致） */
const ALLOWED_PAGE_OPS = new Set(["goto", "navigate", "reload", "go_back", "go_forward", "wait", "wait_load", "wait_network", "screenshot"]);
const ALLOWED_ELEMENT_OPS = new Set(["click", "dblclick", "double_click", "right_click", "fill", "type", "input", "clear", "check", "uncheck", "select", "select_option", "hover", "focus", "press"]);
const ALLOWED_ASSERT_OPS = new Set(["assert_visible", "assert_hidden", "assert_enabled", "assert_disabled", "assert_checked", "assert_text", "assert_contain_text", "assert_value", "assert_url", "assert_title", "assert_count"]);

/** AI 生成的 UI 步骤（已归一化） */
interface GeneratedStep {
  stepType: number;
  opeKey: string;
  opeValue: Record<string, unknown>;
  locatorType: string;
  locatorValue: string;
  description: string;
}

/** AI 生成结果（页面 + 步骤） */
interface GeneratedPlan {
  name: string;
  pageName: string;
  url: string;
  steps: GeneratedStep[];
}

/** 取项目可用的 LLM 配置（is_active=1 取第一条，与 ai.ts activeConfig 一致） */
function activeLlmConfig(db: DatabaseSync, projectId: string): Row | null {
  // entityStore 展开为 camelCase（apiUrl/apiKey/model）——直接 SQL 返回的是 snake 原始行（api_url），读 apiUrl 会永远为空
  const store = createEntityStore(db, "ai_llm_configs");
  const items = store.list(projectId).items as Row[];
  return items.find((c) => c.isActive === true || c.isActive === 1) || null;
}

/** 功能用例行 + 步骤 → AI 生成提示词 */
function buildGenerationPrompt(testcase: Row, steps: Row[]): string {
  const stepLines = steps.length
    ? steps.map((s, i) => `${i + 1}. ${s.description}${s.expectedResult ? `（预期：${s.expectedResult}）` : ""}`).join("\n")
    : "（无显式步骤，请依据用例名称推断核心验证路径）";
  return `你是 UI 自动化测试专家。请把以下功能测试用例转化为可自动执行的 UI 自动化步骤。

## 用例信息
- 用例名称：${testcase.name}（等级：${testcase.level || "P0"}）
- 前置条件：${testcase.precondition || "无"}
- 测试步骤：
${stepLines}

## 输出要求
只输出 JSON（不要 markdown 代码块）：
{
  "name": "UI 用例名称",
  "pageName": "被测页面名称",
  "url": "被测页面地址（步骤中出现 URL 则用之，否则空串）",
  "steps": [
    { "stepType": 0, "opeKey": "goto", "opeValue": {"value": "/login"}, "description": "打开登录页" },
    { "stepType": 0, "opeKey": "fill", "locatorType": "css", "locatorValue": "#username", "opeValue": {"value": "alice"}, "description": "输入用户名" },
    { "stepType": 1, "opeKey": "assert_text", "locatorType": "css", "locatorValue": "#out", "opeValue": {"expected": "登录成功"}, "description": "断言提示文本" }
  ]
}

## 操作键参考
- 页面级（无需 locator）：goto, reload, go_back, go_forward, wait, wait_load, wait_network, screenshot
- 元素级：click, dblclick, right_click, fill, type, clear, check, uncheck, select, hover, focus, press
- 断言：assert_visible, assert_hidden, assert_enabled, assert_disabled, assert_checked, assert_text, assert_contain_text, assert_value, assert_url, assert_title, assert_count

## 约束
- stepType：0=元素操作，1=断言；第一步通常是 goto
- opeValue：输入类用 {"value":"..."}，断言类用 {"expected":"..."}，goto 用 {"value":"路径或 URL"}
- 需要元素的步骤必须给出 locatorType + locatorValue（优先 css/id/text）`;
}

/** 归一化 AI 返回的步骤：过滤非法操作键、补默认值 */
function normalizeSteps(raw: unknown): GeneratedStep[] {
  if (!Array.isArray(raw)) return [];
  const out: GeneratedStep[] = [];
  for (const s of raw) {
    if (!s || typeof s !== "object") continue;
    const opeKey = String((s as Row).opeKey || "").trim().toLowerCase();
    const stepType = Number((s as Row).stepType ?? 0) === 1 ? 1 : 0;
    const valid = stepType === 1
      ? ALLOWED_ASSERT_OPS.has(opeKey)
      : (ALLOWED_PAGE_OPS.has(opeKey) || ALLOWED_ELEMENT_OPS.has(opeKey));
    if (!valid) continue;
    const opeValue = (s as Row).opeValue && typeof (s as Row).opeValue === "object" ? (s as Row).opeValue : {};
    out.push({
      stepType,
      opeKey,
      opeValue: opeValue as Record<string, unknown>,
      locatorType: String((s as Row).locatorType || "css"),
      locatorValue: String((s as Row).locatorValue || ""),
      description: String((s as Row).description || opeKey),
    });
  }
  return out;
}

/** 调用 LLM 生成结构化 UI 步骤；未配置 LLM 或返回非法时抛错 */
async function generateUiPlan(db: DatabaseSync, projectId: string, testcase: Row, steps: Row[]): Promise<GeneratedPlan> {
  const config = activeLlmConfig(db, projectId);
  if (!config) throw new Error("未配置可用 LLM（请在「AI 能力 → LLM 配置」中启用）");
  const system = "你是 UI 自动化测试专家，只输出 JSON。";
  const prompt = buildGenerationPrompt(testcase, steps);
  const completion = await chatComplete(
    { apiUrl: String(config.apiUrl || ""), apiKey: String(config.apiKey || ""), model: String(config.model || "") },
    buildChatMessages(system, [], prompt),
  );
  db.prepare(
    "INSERT INTO ai_token_usage (id, project_id, created_at, updated_at, config_id, session_id, module_key, input_tokens, output_tokens, total_tokens) VALUES (?,?,?,?,?,?,?,?,?,?)",
  ).run(createId(), projectId, now(), now(), String(config.id || ""), "", "testcase_execution", 0, 0, Number(completion.tokensUsed) || 0);
  const parsed = parseModelJson(completion.content);
  if (!parsed || typeof parsed !== "object") throw new Error("模型未返回合法 JSON");
  const stepsNormalized = normalizeSteps(parsed.steps);
  if (!stepsNormalized.length) throw new Error("模型未生成可执行的 UI 步骤");
  return {
    name: String(parsed.name || testcase.name || "AI 生成 UI 用例"),
    pageName: String(parsed.pageName || testcase.name || "AI 探索页面"),
    url: String(parsed.url || ""),
    steps: stepsNormalized,
  };
}

/** 持久化生成的 UI 资产（页面 + 元素 + 页面步骤 + 明细 + 用例 + 用例步骤），返回关联 id */
function persistUiPlan(db: DatabaseSync, projectId: string, plan: GeneratedPlan): { uiTestCaseId: string; pageId: string; pageStepId: string; elementIds: string[] } {
  const ts = now();
  const pageId = createId();
  db.prepare("INSERT INTO ui_pages (id, project_id, created_at, updated_at, module_id, name, url, description) VALUES (?,?,?,?,?,?,?,?)")
    .run(pageId, projectId, ts, ts, "", plan.pageName, plan.url, "AI 探索执行生成");
  const elementIds: string[] = [];
  const elementKeyToId = new Map<string, string>();
  for (const step of plan.steps) {
    if (!step.locatorValue.trim()) continue;
    const key = `${step.locatorType}::${step.locatorValue}`;
    let elId = elementKeyToId.get(key);
    if (!elId) {
      elId = createId();
      elementKeyToId.set(key, elId);
      elementIds.push(elId);
      db.prepare("INSERT INTO ui_elements (id, project_id, page_id, created_at, updated_at, name, locator_type, locator_value, locator_index) VALUES (?,?,?,?,?,?,?,?,?)")
        .run(elId, projectId, pageId, ts, ts, step.description.slice(0, 30) || `元素 ${elementIds.length}`, step.locatorType, step.locatorValue, 0);
    }
  }
  const pageStepId = createId();
  db.prepare("INSERT INTO ui_page_steps (id, project_id, created_at, updated_at, page_id, name, description) VALUES (?,?,?,?,?,?,?)")
    .run(pageStepId, projectId, ts, ts, pageId, plan.pageName ? `${plan.pageName} 主流程` : "AI 主流程", "AI 探索执行生成");
  const detailInsert = db.prepare("INSERT INTO ui_page_step_details (id, project_id, created_at, updated_at, page_step_id, step_type, element_id, step_sort, ope_key, ope_value, description) VALUES (?,?,?,?,?,?,?,?,?,?,?)");
  plan.steps.forEach((step, i) => {
    const key = `${step.locatorType}::${step.locatorValue}`;
    detailInsert.run(createId(), projectId, ts, ts, pageStepId, step.stepType, step.locatorValue.trim() ? elementKeyToId.get(key) || "" : "", i, step.opeKey, JSON.stringify(step.opeValue), step.description);
  });
  const uiTestCaseId = createId();
  db.prepare("INSERT INTO ui_testcases (id, project_id, created_at, updated_at, module_id, name, description, level, status) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(uiTestCaseId, projectId, ts, ts, "", plan.name, "AI 探索执行生成", "P2", "draft");
  db.prepare("INSERT INTO ui_case_step_details (id, project_id, created_at, updated_at, test_case_id, page_step_id, case_sort, case_data, error_retry) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(createId(), projectId, ts, ts, uiTestCaseId, pageStepId, 0, "{}", 0);
  return { uiTestCaseId, pageId, pageStepId, elementIds };
}

/** 删除生成的 UI 资产（未勾选「生成并绑定」时执行后清理） */
function cleanupUiPlan(db: DatabaseSync, projectId: string, ids: { uiTestCaseId: string; pageId: string; pageStepId: string; elementIds: string[] }): void {
  db.prepare("DELETE FROM ui_case_step_details WHERE test_case_id=? AND project_id=?").run(ids.uiTestCaseId, projectId);
  db.prepare("DELETE FROM ui_testcases WHERE id=? AND project_id=?").run(ids.uiTestCaseId, projectId);
  db.prepare("DELETE FROM ui_page_step_details WHERE page_step_id=? AND project_id=?").run(ids.pageStepId, projectId);
  db.prepare("DELETE FROM ui_page_steps WHERE id=? AND project_id=?").run(ids.pageStepId, projectId);
  for (const elId of ids.elementIds) {
    db.prepare("DELETE FROM ui_elements WHERE id=? AND project_id=?").run(elId, projectId);
  }
  db.prepare("DELETE FROM ui_pages WHERE id=? AND project_id=?").run(ids.pageId, projectId);
}

/** hybrid 模式失败后的 AI 诊断：分析失败步骤，把结论追加到执行日志 */
async function aiDiagnoseFailure(db: DatabaseSync, projectId: string, executionRow: Row): Promise<void> {
  try {
    const config = activeLlmConfig(db, projectId);
    if (!config) return;
    // 执行记录行可能是 store 展开后的 camelCase（stepResults 已是数组）或原始 snake_case（JSON 字符串）
    const rawResults = executionRow.stepResults ?? executionRow.step_results ?? [];
    const results: Row[] = Array.isArray(rawResults)
      ? rawResults
      : (() => { try { return JSON.parse(String(rawResults)); } catch { return []; } })();
    const failed = results.filter((r) => r.status === "failed" || r.status === "error");
    if (!failed.length) return;
    const failureText = failed.map((r) => `- [${r.name}] ${r.message}`).join("\n");
    const prompt = `你是 UI 自动化测试专家。以下 UI 用例执行失败，请诊断原因并给出修复建议（200 字以内中文，格式：① 最可能原因 ② 建议修复动作）。\n\n失败步骤：\n${failureText}`;
    const completion = await chatComplete(
      { apiUrl: String(config.apiUrl || ""), apiKey: String(config.apiKey || ""), model: String(config.model || "") },
      buildChatMessages("你是 UI 自动化测试专家，用中文简洁作答。", [], prompt),
    );
    const diagnosis = completion.content.trim().slice(0, 1000);
    if (!diagnosis) return;
    const log = `${String(executionRow.log ?? executionRow.log_ ?? "")}\n[${now()}] [AI 诊断] ${diagnosis}`;
    db.prepare("UPDATE ui_executions SET log=?, updated_at=? WHERE id=?").run(log, now(), String(executionRow.id));
  } catch (err) {
    console.error("[用例执行] AI 诊断失败:", err instanceof Error ? err.message : err);
  }
}

/** 保存绑定关系（ui_testcase_id + execution_mode） */
function saveBinding(db: DatabaseSync, caseId: string, uiTestCaseId: string, mode: ExecutionMode): void {
  db.prepare("UPDATE testcases SET ui_testcase_id=?, execution_mode=?, updated_at=? WHERE id=?")
    .run(uiTestCaseId, mode, now(), caseId);
}

export function createTestcaseExecuteRouter(db: DatabaseSync, pid: Pid): Router {
  const router = Router();

  /**
   * POST /testcases/:id/execute — 功能用例执行（三种模式）
   * body: { executionMode, uiTestCaseId, generatePlaywrightScript, environmentConfigId, browserType, headless, concurrency }
   */
  router.post("/testcases/:id/execute", async (req, res) => {
    const projectId = pid(req);
    if (!projectId) {
      res.status(400).json({ error: "projectId 必填，无法执行功能用例" });
      return;
    }
    const caseId = req.params.id;
    const row = db.prepare("SELECT * FROM testcases WHERE id=? AND project_id=?").get(caseId, projectId) as Row | undefined;
    if (!row) { res.status(404).json({ error: "用例不存在" }); return; }

    const mode = String(req.body?.executionMode || row.execution_mode || "") as ExecutionMode;
    if (!EXECUTION_MODES.includes(mode)) { res.status(400).json({ error: "executionMode 必须是 hybrid/script_only/ai_only" }); return; }
    let uiTestCaseId = String(req.body?.uiTestCaseId || row.ui_testcase_id || "");
    const generateAsset = req.body?.generatePlaywrightScript !== false;
    const envConfigId = String(req.body?.environmentConfigId || "");

    // hybrid/script_only 必须有绑定的 UI 用例
    if ((mode === "hybrid" || mode === "script_only") && !uiTestCaseId) {
      res.status(400).json({ error: "该模式需要先绑定 UI 自动化用例" });
      return;
    }

    // ai_only：LLM 生成结构化 UI 步骤并持久化
    let generatedIds: { uiTestCaseId: string; pageId: string; pageStepId: string; elementIds: string[] } | null = null;
    let generatedUrl = "";
    if (mode === "ai_only") {
      const steps = db.prepare("SELECT * FROM testcase_steps WHERE testcase_id=? ORDER BY step_number ASC").all(caseId) as Row[];
      let plan: GeneratedPlan;
      try {
        plan = await generateUiPlan(db, projectId, row, steps);
      } catch (err: any) {
        res.status(400).json({ error: err?.message || "AI 生成 UI 步骤失败" });
        return;
      }
      generatedUrl = plan.url;
      generatedIds = persistUiPlan(db, projectId, plan);
      uiTestCaseId = generatedIds.uiTestCaseId;
    }

    // 保存绑定（ai_only 未勾选生成资产时不绑定）
    const shouldBind = mode !== "ai_only" || generateAsset;
    saveBinding(db, caseId, shouldBind ? uiTestCaseId : "", mode);

    const baseOpts: UiCaseRunOptions = {
      envConfigId,
      // AI 生成场景无环境配置时，用生成结果的页面 URL 作为相对路径的解析基准
      baseUrl: mode === "ai_only" ? generatedUrl : undefined,
      triggerType: "manual",
      browserType: String(req.body?.browserType || "chromium"),
      headless: req.body?.headless !== false,
      concurrency: Number(req.body?.concurrency) || 1,
    };

    let executionId = "";
    if (mode === "ai_only" && generatedIds && !generateAsset) {
      // 未勾选生成资产：执行完成后清理生成的 UI 记录（执行记录保留作为日志）
      const cleanupIds = generatedIds;
      const execution = startUiCaseExecution(db, projectId, uiTestCaseId, {
        ...baseOpts,
        onComplete: async (updated) => {
          cleanupUiPlan(db, projectId, cleanupIds);
          if (Number(updated.status) === 3) await aiDiagnoseFailure(db, projectId, updated);
        },
      });
      executionId = execution.id;
    } else if (mode === "hybrid") {
      const execution = startUiCaseExecution(db, projectId, uiTestCaseId, {
        ...baseOpts,
        onComplete: async (updated) => {
          if (Number(updated.status) === 3) await aiDiagnoseFailure(db, projectId, updated);
        },
      });
      executionId = execution.id;
    } else {
      const execution = startUiCaseExecution(db, projectId, uiTestCaseId, baseOpts);
      executionId = execution.id;
    }

    res.json({ executionId, mode, uiTestCaseId, generateAsset: shouldBind });
  });

  return router;
}
