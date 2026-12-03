/**
 * SP4 AI — 配置 / 提示词 / 对话 / 生成路由
 *
 * 挂载在 /api/ai 下。LLM 配置、提示词、会话、消息走通用实体 store；
 * 对话与用例生成调用 llm-client + ai-orchestrator（含试跑修复循环）。
 */
import { Router } from "express";
import { all, getDb } from "../data/db.js";
import { createEntityStore } from "./autotest-api-store.js";
import { createCaseStore } from "./autotest-cases.js";
import { toApiTestDefinition } from "./autotest-tasks.js";
import { runApiTest } from "../api-test-runner.js";
import { chatComplete, buildChatMessages, fetchModels } from "../ai/llm-client.js";
import { buildApiCasePrompt, buildUiCasePrompt, parseModelJson, shouldStopRepair } from "./ai-orchestrator.js";
import { PROMPT_TEMPLATES } from "../data/prompt-templates.js";

const router = Router();
const configs = createEntityStore(getDb(), "ai_llm_configs");
const prompts = createEntityStore(getDb(), "ai_prompts");
const sessions = createEntityStore(getDb(), "ai_chat_sessions");
const messages = createEntityStore(getDb(), "ai_chat_messages");
const pid = (req: any) => String(req.query.projectId || req.body?.projectId || "");

/** 取当前项目可用的 LLM 配置（is_active=1，取第一条） */
function activeConfig(projectId: string) {
  return configs.list(projectId, { isActive: "1" }).items[0] || null;
}

/** 取激活提示词内容，没有则回退默认系统提示 */
function activeSystemPrompt(projectId: string, fallback: string): string {
  const rows = all("ai_prompts") as any[];
  const hit = rows.find((r) => String(r.project_id || "") === projectId && Number(r.is_active) === 1);
  return (hit?.content && String(hit.content)) || fallback;
}

function messageItems(sessionId: string) {
  return (all("ai_chat_messages") as any[])
    .filter((r) => String(r.session_id || "") === sessionId)
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
    .map((r) => ({
      id: r.id,
      role: r.role,
      content: r.content,
      metadata: r.metadata,
      createdAt: r.created_at,
    }));
}

/** 剔除 apiKey 明文，仅回传是否已配置标志 */
function sanitizeConfig(item: any) {
  if (!item) return item;
  const { apiKey, ...rest } = item;
  return { ...rest, apiKeyConfigured: !!apiKey };
}

// ── LLM 配置 ──
router.get("/configs", (req, res) => {
  const { items, total } = configs.list(pid(req));
  res.json({ items: items.map(sanitizeConfig), total });
});

/** POST /configs/fetch-models — 按 apiUrl/apiKey 拉取 OpenAI 兼容模型列表；传 id 时可沿用已存密钥 */
router.post("/configs/fetch-models", async (req, res) => {
  const body = req.body || {};
  const id = String(body.id || "");
  let apiUrl = String(body.apiUrl || "");
  let apiKey = String(body.apiKey || "");
  if (id) {
    const existing = configs.get(pid(req), id);
    if (!existing) { res.status(404).json({ error: "not found" }); return; }
    apiUrl = apiUrl || String(existing.apiUrl || "");
    // 未显式提供 apiKey 时沿用已存的（前端编辑时密钥留空表示不修改）
    apiKey = apiKey || String(existing.apiKey || "");
  }
  if (!apiUrl) { res.status(400).json({ error: "请先填写 API 地址" }); return; }
  try {
    const models = await fetchModels({ apiUrl, apiKey });
    res.json({ ok: true, models });
  } catch (err: any) {
    const message = err?.message === "fetch failed" ? "无法连接到 API 地址，请检查地址与网络" : (err?.message || "获取模型列表失败");
    res.status(400).json({ ok: false, error: message });
  }
});

router.get("/configs/:id", (req, res) => {
  const item = configs.get(pid(req), req.params.id);
  if (!item) { res.status(404).json({ error: "not found" }); return; }
  res.json(sanitizeConfig(item));
});
router.post("/configs", (req, res) => {
  const projectId = pid(req);
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  res.status(201).json(sanitizeConfig(configs.create({ ...(req.body || {}), projectId })));
});
router.put("/configs/:id", (req, res) => {
  const item = configs.update(pid(req), req.params.id, req.body || {});
  if (!item) { res.status(404).json({ error: "not found" }); return; }
  res.json(sanitizeConfig(item));
});
router.delete("/configs/:id", (req, res) => {
  if (!configs.remove(pid(req), req.params.id)) { res.status(404).json({ error: "not found" }); return; }
  res.json({ ok: true });
});

/** POST /configs/:id/test — 用一条极简消息验证配置连通性（不落库） */
router.post("/configs/:id/test", async (req, res) => {
  const item = configs.get(pid(req), req.params.id);
  if (!item) { res.status(404).json({ error: "not found" }); return; }
  if (!item.apiKey) { res.status(400).json({ error: "该配置未填写 API Key" }); return; }
  try {
    const result = await chatComplete(
      item,
      buildChatMessages("你是一个连通性测试助手。请只回复 OK 两个字母。", [], "请回复 OK 以确认连接正常。")
    );
    res.json({ ok: true, model: item.model, content: String(result.content || "").slice(0, 200), tokensUsed: result.tokensUsed });
  } catch (err: any) {
    res.status(400).json({ ok: false, error: err?.message || "连接测试失败" });
  }
});

// ── 提示词 ──
/** GET /prompt-templates — 内置提示词模板库（只读，供一键导入） */
router.get("/prompt-templates", (_req, res) => {
  res.json({ items: PROMPT_TEMPLATES.map((t, i) => ({ id: String(i), ... t })), total: PROMPT_TEMPLATES.length });
});

router.get("/prompts", (req, res) => res.json(prompts.list(pid(req))));
router.get("/prompts/:id", (req, res) => {
  const item = prompts.get(pid(req), req.params.id);
  if (!item) { res.status(404).json({ error: "not found" }); return; }
  res.json(item);
});
router.post("/prompts", (req, res) => {
  const projectId = pid(req);
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  res.status(201).json(prompts.create({ ...(req.body || {}), projectId }));
});
router.put("/prompts/:id", (req, res) => {
  const item = prompts.update(pid(req), req.params.id, req.body || {});
  if (!item) { res.status(404).json({ error: "not found" }); return; }
  res.json(item);
});
router.delete("/prompts/:id", (req, res) => {
  if (!prompts.remove(pid(req), req.params.id)) { res.status(404).json({ error: "not found" }); return; }
  res.json({ ok: true });
});

// ── 会话 ──
router.get("/sessions", (req, res) => res.json(sessions.list(pid(req))));
router.get("/sessions/:id", (req, res) => {
  const item = sessions.get(pid(req), req.params.id);
  if (!item) { res.status(404).json({ error: "not found" }); return; }
  res.json(item);
});
router.post("/sessions", (req, res) => {
  const row = sessions.create({
    projectId: pid(req),
    title: req.body?.title || "新会话",
    moduleKey: req.body?.moduleKey || "",
  });
  res.status(201).json(row);
});
router.put("/sessions/:id", (req, res) => {
  const item = sessions.update(pid(req), req.params.id, req.body || {});
  if (!item) { res.status(404).json({ error: "not found" }); return; }
  res.json(item);
});
router.delete("/sessions/:id", (req, res) => {
  if (!sessions.remove(pid(req), req.params.id)) { res.status(404).json({ error: "not found" }); return; }
  res.json({ ok: true });
});

// ── 会话消息 ──
router.get("/sessions/:id/messages", (req, res) => {
  const session = sessions.get(pid(req), req.params.id);
  if (!session) { res.status(404).json({ error: "not found" }); return; }
  res.json({ items: messageItems(req.params.id) });
});

// ── AI 会话（非流式） ──
router.post("/chat", async (req, res) => {
  try {
    const { sessionId, content } = req.body || {};
    if (!sessionId || !content) { res.status(400).json({ error: "sessionId 与 content 必填" }); return; }
    const session = sessions.get(pid(req), String(sessionId));
    if (!session) { res.status(404).json({ error: "会话不存在" }); return; }

    messages.create({
      projectId: pid(req), sessionId: String(sessionId), role: "human",
      content: String(content), metadata: "{}",
    });

    const config = activeConfig(pid(req));
    if (!config) { res.status(400).json({ error: "未配置可用 LLM" }); return; }

    const history = messageItems(String(sessionId)).map((m) => ({
      role: m.role === "ai" ? "assistant" : (m.role === "human" ? "user" : m.role),
      content: m.content,
    })) as Array<{ role: "user" | "assistant"; content: string }>;
    // 最后一条刚存入的是本次用户消息，从历史里剔除，作为 user 单独传入
    history.pop();

    const system = config.systemPrompt || activeSystemPrompt(pid(req), "你是一个测试自动化助手。");
    const result = await chatComplete(config, buildChatMessages(system, history, String(content)));
    messages.create({
      projectId: pid(req), sessionId: String(sessionId), role: "ai",
      content: result.content, metadata: JSON.stringify({ tokensUsed: result.tokensUsed }),
    });
    res.json({ content: result.content, tokensUsed: result.tokensUsed });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "对话失败" });
  }
});

// ── AI 生成接口用例（含试跑修复循环） ──
router.post("/generate/api-case", async (req, res) => {
  try {
    const projectId = String(req.body?.projectId || "");
    const interfaceId = String(req.body?.interfaceId || "");
    const environmentId = req.body?.environmentId ? String(req.body.environmentId) : undefined;
    const userHint = String(req.body?.userHint || "");

    const iface = (all("api_interfaces") as any[]).find(
      (r) => String(r.id) === interfaceId && (!projectId || String(r.project_id || "") === projectId)
    );
    if (!iface) { res.status(404).json({ error: "接口不存在" }); return; }

    const config = activeConfig(projectId);
    if (!config) { res.status(400).json({ error: "未配置可用 LLM" }); return; }

    const envNames = (all("environments") as any[]).map((e) => String(e.name || "")).filter(Boolean);
    const parseIface = (raw: any, fb: any) => {
      if (raw === undefined || raw === null || raw === "") return fb;
      if (typeof raw !== "string") return raw;
      try { return JSON.parse(raw); } catch { return fb; }
    };
    const ifaceView = {
      name: iface.name, method: iface.method, url: iface.url,
      headers: parseIface(iface.headers, []), params: parseIface(iface.params, []),
      body: parseIface(iface.body, {}),
    };

    const system = activeSystemPrompt(projectId, "你是接口自动化测试专家，只输出 JSON。");
    let attempt = 0;
    let finalStatus = "unknown";
    let caseId = "";
    let stepId = "";
    let stepName = "";
    let lastInterfaceData: any = null;
    let repairNote = "";
    let reportId = "";

    while (true) {
      attempt++;
      const userPrompt = buildApiCasePrompt(ifaceView, envNames, repairNote ? `${userHint}\n上一次试跑失败：${repairNote}` : userHint);
      const completion = await chatComplete(config, buildChatMessages(system, [], userPrompt));
      const parsed = parseModelJson(completion.content);
      if (!parsed) {
        if (shouldStopRepair(attempt)) { finalStatus = "parse_failed"; break; }
        repairNote = "模型未返回合法 JSON";
        continue;
      }

      const step = Array.isArray(parsed.steps) && parsed.steps.length > 0 ? parsed.steps[0] : null;
      if (!step || !step.interfaceData) {
        if (shouldStopRepair(attempt)) { finalStatus = "invalid_step"; break; }
        repairNote = "缺少 steps[0].interfaceData";
        continue;
      }

      if (!caseId) {
        const created = createCaseStore(getDb()).createInterfaceCase(projectId, {
          name: parsed.name || iface.name || "AI 生成用例",
          interfaceId,
          priority: parsed.priority || "P2",
        });
        caseId = created.id;
        const stepRow = createCaseStore(getDb()).addInterfaceStep(
          projectId, caseId, "main", JSON.stringify(step.interfaceData), interfaceId
        );
        stepId = stepRow.id;
      }

      stepName = step.name || "AI 步骤";
      lastInterfaceData = step.interfaceData;

      const definition = toApiTestDefinition({
        name: stepName,
        interfaceData: { ...step.interfaceData, environmentId: environmentId || step.interfaceData?.environmentId || "" },
      });
      const report = await runApiTest(definition);
      finalStatus = report.status;
      reportId = report.id || "";

      if (report.status === "success" || shouldStopRepair(attempt)) break;

      const failed = (report.assertion_results || []).filter((a: any) => !a.passed);
      repairNote = failed.length
        ? failed.map((a: any) => `${a.message || a.source}`).join("；")
        : (report.error_message || `执行状态 ${report.status}`);
    }

    // 无论成功/失败，循环结束后统一把最后一次的 interfaceData 落库，避免修复结果未持久化
    if (caseId && stepId && lastInterfaceData) {
      createCaseStore(getDb()).updateInterfaceStep(projectId, stepId, {
        interfaceData: lastInterfaceData,
      });
    }

    res.json({ caseId, stepId, attempts: attempt, finalStatus, reportId });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "生成接口用例失败" });
  }
});

// ── AI 生成 UI 用例 ──
router.post("/generate/ui-case", async (req, res) => {
  try {
    const projectId = String(req.body?.projectId || "");
    const pageId = String(req.body?.pageId || "");
    const userHint = String(req.body?.userHint || "");

    const page = (all("ui_pages") as any[]).find(
      (r) => String(r.id) === pageId && (!projectId || String(r.project_id || "") === projectId)
    );
    if (!page) { res.status(404).json({ error: "页面不存在" }); return; }

    const config = activeConfig(projectId);
    if (!config) { res.status(400).json({ error: "未配置可用 LLM" }); return; }

    const elements = (all("ui_elements") as any[]).filter((r) => String(r.page_id || "") === pageId);
    const system = activeSystemPrompt(projectId, "你是 UI 自动化测试专家，只输出 JSON。");
    const prompt = buildUiCasePrompt(
      { name: page.name, url: page.url },
      elements.map((e) => ({ name: e.name, locatorType: e.locator_type, locatorValue: e.locator_value })),
      userHint
    );
    const completion = await chatComplete(config, buildChatMessages(system, [], prompt));
    const parsed = parseModelJson(completion.content);
    if (!parsed) { res.status(400).json({ error: "模型未返回合法 JSON" }); return; }

    const testcaseStore = createEntityStore(getDb(), "ui_testcases");
    const pageStepStore = createEntityStore(getDb(), "ui_page_steps");
    const detailStore = createEntityStore(getDb(), "ui_page_step_details");

    const testcase = testcaseStore.create({
      projectId, name: parsed.name || page.name || "AI 生成 UI 用例",
    });
    const pageStep = pageStepStore.create({
      projectId, pageId, name: page.name ? `${page.name} 主流程` : "AI 主流程",
    });

    const steps: any[] = Array.isArray(parsed.steps) ? parsed.steps : [];
    steps.forEach((s, i) => {
      detailStore.create({
        projectId,
        pageStepId: pageStep.id,
        stepType: Number(s.stepType ?? 0) || 0,
        opeKey: String(s.opeKey || "click"),
        opeValue: JSON.stringify(s.opeValue || {}),
        stepSort: i,
      });
    });

    res.json({ caseId: testcase.id, pageStepId: pageStep.id });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "生成 UI 用例失败" });
  }
});

export default router;
