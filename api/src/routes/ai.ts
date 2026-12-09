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
import { chatComplete, chatCompleteStream, buildChatMessages, fetchModels } from "../ai/llm-client.js";
import { buildApiCasePrompt, buildUiCasePrompt, buildFunctionalCasePrompt, parseModelJson, normalizeFunctionalCases, shouldStopRepair } from "./ai-orchestrator.js";
import { PROMPT_TEMPLATES } from "../data/prompt-templates.js";
import { createId, now } from "../data/db-util.js";
import { upsertTestcase } from "./testcase-center.js";

const router = Router();
const configs = createEntityStore(getDb(), "ai_llm_configs");
const prompts = createEntityStore(getDb(), "ai_prompts");
const sessions = createEntityStore(getDb(), "ai_chat_sessions");
const messages = createEntityStore(getDb(), "ai_chat_messages");
const pid = (req: any) => String(req.query.projectId || req.body?.projectId || "");

/** 取当前项目可用的 LLM 配置（is_active=1，取第一条）。注意 is_active 经 expand 是 boolean，不能用 "1" 过滤 */
function activeConfig(projectId: string) {
  return configs.list(projectId).items.find((c: any) => c.isActive === true || c.isActive === 1) || null;
}

/** 取激活提示词内容，没有则回退默认系统提示 */
function activeSystemPrompt(projectId: string, fallback: string): string {
  const rows = all("ai_prompts") as any[];
  const hit = rows.find((r) => String(r.project_id || "") === projectId && Number(r.is_active) === 1);
  return (hit?.content && String(hit.content)) || fallback;
}

/** 记录 token 用量（独立于会话，删除会话不影响统计），并累加会话 token_used */
function recordTokenUsage(projectId: string, config: any, sessionId: string, moduleKey: string, usage: { inputTokens?: number; outputTokens?: number; totalTokens: number }) {
  const db = getDb();
  const input = Math.max(0, Number(usage.inputTokens) || 0);
  const output = Math.max(0, Number(usage.outputTokens) || 0);
  const total = Math.max(0, Number(usage.totalTokens) || 0);
  if (total <= 0) return;
  db.prepare(
    `INSERT INTO ai_token_usage (id, project_id, created_at, updated_at, config_id, session_id, module_key, input_tokens, output_tokens, total_tokens)
     VALUES (?,?,?,?,?,?,?,?,?,?)`
  ).run(createId(), projectId, now(), now(), String(config?.id || ""), String(sessionId || ""), String(moduleKey || ""), input, output, total);
  if (sessionId) {
    db.prepare("UPDATE ai_chat_sessions SET token_used = COALESCE(token_used, 0) + ?, updated_at=? WHERE id=?").run(total, now(), sessionId);
  }
}

/** 会话标题自动生成：默认/空标题时用首条用户消息截断命名 */
function autoTitle(sessionId: string, firstUserMessage: string) {
  const db = getDb();
  const row = db.prepare("SELECT title FROM ai_chat_sessions WHERE id=?").get(sessionId) as any;
  const current = String(row?.title || "").trim();
  if (current && current !== "新会话") return;
  const title = firstUserMessage.replace(/\s+/g, " ").trim().slice(0, 30) || "新会话";
  db.prepare("UPDATE ai_chat_sessions SET title=?, updated_at=? WHERE id=?").run(title, now(), sessionId);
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
  const projectId = pid(req);
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  const item = configs.get(projectId, req.params.id);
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
  const session = resolveChatSession(req, req.params.id);
  if (!session) { res.status(404).json({ error: "not found" }); return; }
  res.json({ items: messageItems(req.params.id) });
});

/** 消息类调用通用的会话解析：前端通常不带 projectId，先按 id 直查会话（id 全局唯一），再校验归属并反查 projectId */
function resolveChatSession(req: any, sessionId: string): Record<string, any> | null {
  const db = getDb();
  const sessionRow = db.prepare("SELECT * FROM ai_chat_sessions WHERE id=?").get(String(sessionId)) as Record<string, any> | undefined;
  if (!sessionRow) return null;
  const reqPid = String(req.query.projectId || req.body?.projectId || "");
  // 显式带了 projectId 时校验归属（防止跨项目读取）；未带则以会话自身归属为准
  if (reqPid && String(sessionRow.project_id || "") !== reqPid) return null;
  return sessionRow;
}

// ── AI 会话（非流式） ──
router.post("/chat", async (req, res) => {
  try {
    const { sessionId, content } = req.body || {};
    if (!sessionId || !content) { res.status(400).json({ error: "sessionId 与 content 必填" }); return; }
    const session = resolveChatSession(req, String(sessionId));
    if (!session) { res.status(404).json({ error: "会话不存在" }); return; }
    const projectId = String(session.project_id || "");

    messages.create({
      projectId, sessionId: String(sessionId), role: "human",
      content: String(content), metadata: "{}",
    });

    const config = activeConfig(projectId);
    if (!config) { res.status(400).json({ error: "未配置可用 LLM" }); return; }

    const history = messageItems(String(sessionId)).map((m) => ({
      role: m.role === "ai" ? "assistant" : (m.role === "human" ? "user" : m.role),
      content: m.content,
    })) as Array<{ role: "user" | "assistant"; content: string }>;
    // 最后一条刚存入的是本次用户消息，从历史里剔除，作为 user 单独传入
    history.pop();

    const system = config.systemPrompt || activeSystemPrompt(projectId, "你是一个测试自动化助手。");
    const result = await chatComplete(config, buildChatMessages(system, history, String(content)));
    messages.create({
      projectId, sessionId: String(sessionId), role: "ai",
      content: result.content, metadata: JSON.stringify({ tokensUsed: result.tokensUsed }),
    });
    recordTokenUsage(projectId, config, String(sessionId), String(session.module_key || "chat"), { totalTokens: result.tokensUsed });
    autoTitle(String(sessionId), String(content));
    res.json({ content: result.content, tokensUsed: result.tokensUsed });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "对话失败" });
  }
});

// ── AI 会话（SSE 流式）──
router.post("/chat/stream", async (req, res) => {
  const { sessionId, content } = req.body || {};
  if (!sessionId || !content) { res.status(400).json({ error: "sessionId 与 content 必填" }); return; }
  const session = resolveChatSession(req, String(sessionId));
  if (!session) { res.status(404).json({ error: "会话不存在" }); return; }
  const projectId = String(session.project_id || "");
  const config = activeConfig(projectId);
  if (!config) { res.status(400).json({ error: "未配置可用 LLM" }); return }

  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  const send = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    messages.create({
      projectId, sessionId: String(sessionId), role: "human",
      content: String(content), metadata: "{}",
    });
    const history = messageItems(String(sessionId)).map((m) => ({
      role: m.role === "ai" ? "assistant" : (m.role === "human" ? "user" : m.role),
      content: m.content,
    })) as Array<{ role: "user" | "assistant"; content: string }>;
    history.pop();

    const system = config.systemPrompt || activeSystemPrompt(projectId, "你是一个测试自动化助手。");
    const result = await chatCompleteStream(config, buildChatMessages(system, history, String(content)), {
      onDelta: (delta) => send("delta", { text: delta }),
    });
    const saved = messages.create({
      projectId, sessionId: String(sessionId), role: "ai",
      content: result.content, metadata: JSON.stringify({ tokensUsed: result.totalTokens }),
    });
    recordTokenUsage(projectId, config, String(sessionId), String(session.module_key || "chat"), {
      inputTokens: result.inputTokens, outputTokens: result.outputTokens, totalTokens: result.totalTokens,
    });
    autoTitle(String(sessionId), String(content));
    send("done", { messageId: saved.id, content: result.content, tokensUsed: result.totalTokens });
  } catch (err: any) {
    send("error", { error: err?.message || "对话失败" });
  } finally {
    res.end();
  }
});

// ── 会话批量删除 ──
router.post("/sessions/batch-delete", (req, res) => {
  const projectId = pid(req);
  const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  if (!ids.length) { res.status(400).json({ error: "请提供要删除的会话 ID 列表" }); return; }
  const db = getDb();
  const placeholders = ids.map(() => "?").join(",");
  const scopedIds = (db.prepare(`SELECT id FROM ai_chat_sessions WHERE project_id=? AND id IN (${placeholders})`).all(projectId, ...ids) as Array<{ id: string }>).map((row) => String(row.id));
  if (!scopedIds.length) { res.json({ ok: true, deleted: 0 }); return; }
  const scopedPlaceholders = scopedIds.map(() => "?").join(",");
  db.prepare(`DELETE FROM ai_chat_messages WHERE session_id IN (${scopedPlaceholders})`).run(...scopedIds);
  const changes = db.prepare(`DELETE FROM ai_chat_sessions WHERE project_id=? AND id IN (${scopedPlaceholders})`).run(projectId, ...scopedIds).changes;
  res.json({ ok: true, deleted: changes });
});

// ── Token 用量统计 ──
router.get("/token-usage", (req, res) => {
  const projectId = pid(req);
  const days = Math.max(1, Math.min(90, Number(req.query.days) || 7));
  const db = getDb();
  const rows = (db.prepare(
    `SELECT * FROM ai_token_usage WHERE project_id=? ORDER BY created_at DESC`
  ).all(projectId) as any[]).filter((r) => {
    const t = Date.parse(String(r.created_at || ""));
    return !Number.isNaN(t) && t >= Date.now() - days * 86400000;
  });
  const totals = rows.reduce(
    (acc, r) => ({
      input: acc.input + (Number(r.input_tokens) || 0),
      output: acc.output + (Number(r.output_tokens) || 0),
      total: acc.total + (Number(r.total_tokens) || 0),
      requests: acc.requests + 1,
    }),
    { input: 0, output: 0, total: 0, requests: 0 }
  );
  // 按天汇总（近 N 天，含今天）
  const byDay: Record<string, { input: number; output: number; total: number }> = {};
  for (let i = days - 1; i >= 0; i--) {
    const key = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    byDay[key] = { input: 0, output: 0, total: 0 };
  }
  for (const r of rows) {
    const key = String(r.created_at || "").slice(0, 10);
    if (byDay[key]) {
      byDay[key].input += Number(r.input_tokens) || 0;
      byDay[key].output += Number(r.output_tokens) || 0;
      byDay[key].total += Number(r.total_tokens) || 0;
    }
  }
  // 按模块汇总
  const byModule: Record<string, number> = {};
  for (const r of rows) {
    const key = String(r.module_key || "other") || "other";
    byModule[key] = (byModule[key] || 0) + (Number(r.total_tokens) || 0);
  }
  res.json({ totals, byDay, byModule, records: rows.slice(0, 50) });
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
      recordTokenUsage(projectId, config, "", "api_case_gen", { totalTokens: completion.tokensUsed });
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
    recordTokenUsage(projectId, config, "", "ui_case_gen", { totalTokens: completion.tokensUsed });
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

/**
 * AI 生成功能测试用例（测试用例管理模块）
 *
 * 与 /generate/api-case、/generate/ui-case 的差异：生成的是「人读的功能用例」
 * （名称/前置/步骤描述/预期结果），落库到 testcases + testcase_steps。
 *
 * 支持 preview=true 只返回草稿不入库，供前端「预览 → 勾选 → 入库」使用。
 */
router.post("/generate/testcase", async (req, res) => {
  try {
    const projectId = String(req.body?.projectId || "");
    const requirement = String(req.body?.requirement || "");
    const userHint = String(req.body?.userHint || "");
    const moduleId = String(req.body?.moduleId || "");
    const preview = req.body?.preview !== false;
    const options = {
      testType: String(req.body?.testType || "functional"),
      level: String(req.body?.level || "P2"),
      count: Math.max(1, Math.min(Number(req.body?.count) || 3, 20)),
    };

    if (!requirement.trim()) { res.status(400).json({ error: "请填写需求描述" }); return; }
    if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }

    const config = activeConfig(projectId);
    if (!config) { res.status(400).json({ error: "未配置可用 LLM" }); return; }

    // 模块必须属于当前项目（为空则挂根级）
    let targetModuleId = "";
    if (moduleId) {
      const module = (all("testcase_modules") as any[]).find(
        (r) => String(r.id) === moduleId && String(r.project_id || "") === projectId
      );
      if (!module) { res.status(404).json({ error: "模块不存在" }); return; }
      targetModuleId = moduleId;
    }

    const system = activeSystemPrompt(projectId, "你是资深测试工程师，只输出 JSON。");
    const userPrompt = buildFunctionalCasePrompt(requirement, options, userHint);
    const completion = await chatComplete(config, buildChatMessages(system, [], userPrompt));
    recordTokenUsage(projectId, config, "", "functional_case_gen", { totalTokens: completion.tokensUsed });

    const parsed = parseModelJson(completion.content);
    if (!parsed) { res.status(400).json({ error: "模型未返回合法 JSON" }); return; }

    const drafts = normalizeFunctionalCases(parsed, options);
    if (!drafts.length) { res.status(400).json({ error: "模型未生成有效的测试用例" }); return; }

    // preview：只返回草稿，不写库
    if (preview) {
      res.json({
        ok: true, preview: true, count: drafts.length,
        tokensUsed: completion.tokensUsed,
        testcases: drafts.map((d) => ({
          name: d.name, precondition: d.precondition, level: d.level,
          testType: d.testType, notes: d.notes, steps: d.steps,
        })),
      });
      return;
    }

    // 直接入库
    const created: string[] = [];
    for (const draft of drafts) {
      const api = upsertTestcase(getDb(), projectId, {
        ...draft, moduleId: targetModuleId, reviewStatus: "pending_review",
      });
      created.push(api.id);
    }
    res.status(201).json({ ok: true, preview: false, created: created.length, ids: created, tokensUsed: completion.tokensUsed });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "生成功能测试用例失败" });
  }
});

// ── AI 批量生成接口测试用例（对齐 WHartTest：生成范围/登录前置/业务描述） ──

/** 批量生成的提示词构建（对齐 WHartTest 生成规范：基本功能验证/参数验证/登录前置/业务描述） */
function buildBatchCasePrompt(ifaceView: any, scopeText: string, loginView: any | null, businessDescription: string): string {
  const loginNote = loginView
    ? `\n【登录前置】每条用例的第一个步骤必须是调用登录接口获取鉴权凭证，登录接口定义：${JSON.stringify(loginView)}；登录返回的 token 以 {{shareToken}} 等变量引用（从提取规则获得），后续步骤复用。`
    : "";
  const bizNote = businessDescription ? `\n【业务描述】${businessDescription}（业务规则相关场景归入基本功能验证的分支场景或参数验证的组合校验）` : "";
  return `请为以下接口批量生成接口测试用例（生成范围：${scopeText}）。

【接口定义】${JSON.stringify(ifaceView)}
${loginNote}${bizNote}

【生成规则（对齐 AutoTest 规范）】
1. 只输出 JSON 对象：{"cases":[{"name":"[接口名]-[类别]-[简述]","priority":"P0|P1|P2","description":"用例描述","steps":[{"name":"步骤名","interfaceData":{"method":"GET","url":"...","headers":[],"params":[],"pathParams":[],"body":{}}}]}]}
2. 基本功能验证（勾选时必生成，2~4 条）：正向主流程 + 业务规则分支；断言三件套 status_code/业务码/关键字段。
3. 参数验证（勾选时必生成，按参数收敛）：必填缺失每必填参数 1 条、类型错误每类型代表 1 条、有范围约束的参数边界值 2 条；免鉴权 401、资源不存在等鉴权/数据状态类异常不属于参数验证，禁止计入。
4. 每条用例的 steps 是完整可执行序列（含必要的鉴权前置）；URL 支持 {{变量名}} 占位。
5. 禁止以任何总量/配额理由裁剪用例；接口无对应参数维度时跳过该维度。`;
}

/** 对单个接口生成并落库多条用例；返回生成的用例清单 */
async function generateCasesForOneInterface(
  projectId: string, iface: any, scopes: string[], loginView: any | null,
  businessDescription: string, config: any, system: string, store: ReturnType<typeof createCaseStore>,
): Promise<{ cases: Array<{ id: string; name: string; interfaceName: string }>; tokensUsed: number }> {
  const parseIface = (raw: any, fb: any) => {
    if (raw === undefined || raw === null || raw === "") return fb;
    if (typeof raw !== "string") return raw;
    try { return JSON.parse(raw); } catch { return fb; }
  };
  const ifaceView = {
    name: iface.name, method: iface.method, url: iface.url,
    headers: parseIface(iface.headers, []), params: parseIface(iface.params, []),
    pathParams: parseIface(iface.path_params, []), body: parseIface(iface.body, {}),
  };
  const scopeText = scopes.includes("params") && scopes.includes("basic")
    ? "基本功能验证 + 参数验证"
    : scopes.includes("params") ? "仅参数验证" : "仅基本功能验证";
  const userPrompt = buildBatchCasePrompt(ifaceView, scopeText, loginView, businessDescription);

  const completion = await chatComplete(config, buildChatMessages(system, [], userPrompt));
  recordTokenUsage(projectId, config, "", "api_case_batch_gen", { totalTokens: completion.tokensUsed });
  // FIX-P2-TOKENS：累计 token 用量（此前批量生成响应 tokensUsed 恒为 0）
  let tokensUsed = completion.tokensUsed || 0;
  // 免费模型对复杂提示偶发输出不可解析，解析失败重试一次
  let parsed = parseModelJson(completion.content);
  if (!parsed || !Array.isArray(parsed?.cases) || !parsed.cases.length) {
    const retry = await chatComplete(config, buildChatMessages(system, [], `${userPrompt}\n\n【重要】上一次输出无法解析。请严格只输出一个 JSON 对象，不要任何其他文字或 markdown 代码块。`));
    tokensUsedRetryRecord(projectId, config, retry.tokensUsed);
    tokensUsed += retry.tokensUsed || 0;
    parsed = parseModelJson(retry.content);
  }
  const cases = Array.isArray(parsed?.cases) ? parsed.cases : [];

  const createdCases: Array<{ id: string; name: string; interfaceName: string }> = [];
  for (const c of cases) {
    const created = store.createInterfaceCase(projectId, {
      name: String(c.name || `${iface.name} 用例`),
      interfaceId: String(iface.id),
      priority: ["P0", "P1", "P2", "P3"].includes(String(c.priority)) ? String(c.priority) : "P2",
    });
    const steps: any[] = Array.isArray(c.steps) ? c.steps : [];
    // 本地用例模型 = precondition(0..n) + 唯一 main：登录前置/后续步骤为 precondition，首业务步骤为 main
    const validSteps = steps.filter((s) => s?.interfaceData);
    validSteps.forEach((s, idx) => {
      const role: "main" | "precondition" = idx === 0 ? "main" : "precondition";
      store.addInterfaceStep(projectId, created.id, role, JSON.stringify({ name: String(s.name || `步骤${idx + 1}`), ...s.interfaceData }), String(iface.id));
    });
    createdCases.push({ id: created.id, name: created.name, interfaceName: String(iface.name) });
  }
  return { cases: createdCases, tokensUsed };
}

/** 重试请求的 token 记录 */
function tokensUsedRetryRecord(projectId: string, config: any, tokens: number) {
  recordTokenUsage(projectId, config, "", "api_case_batch_gen", { totalTokens: tokens });
}

router.post("/generate/api-cases-batch", async (req, res) => {
  try {
    const projectId = String(req.body?.projectId || "");
    const interfaceIds: string[] = Array.isArray(req.body?.interfaceIds) ? req.body.interfaceIds.map(String) : [];
    const scopes: string[] = Array.isArray(req.body?.scopes) && req.body.scopes.length
      ? req.body.scopes.map(String).filter((s: string) => ["basic", "params"].includes(s))
      : ["basic"];
    const loginInterfaceId = String(req.body?.loginInterfaceId || "");
    const businessDescription = String(req.body?.businessDescription || "").trim();

    if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
    if (!interfaceIds.length) { res.status(400).json({ error: "请至少选择一个接口" }); return; }

    const config = activeConfig(projectId);
    if (!config) { res.status(400).json({ error: "未配置可用 LLM" }); return; }

    const interfaces = (all("api_interfaces") as any[]).filter(
      (r) => interfaceIds.includes(String(r.id)) && (!projectId || String(r.project_id || "") === projectId),
    );
    if (!interfaces.length) { res.status(404).json({ error: "所选接口不存在" }); return; }

    // 登录接口（可选）：作为鉴权用例的登录前置步骤
    const loginIface = loginInterfaceId
      ? (all("api_interfaces") as any[]).find((r) => String(r.id) === loginInterfaceId)
      : undefined;
    const parseIface = (raw: any, fb: any) => {
      if (raw === undefined || raw === null || raw === "") return fb;
      if (typeof raw !== "string") return raw;
      try { return JSON.parse(raw); } catch { return fb; }
    };
    const loginView = loginIface
      ? { name: loginIface.name, method: loginIface.method, url: loginIface.url, headers: parseIface(loginIface.headers, []), params: parseIface(loginIface.params, []), body: parseIface(loginIface.body, {}) }
      : null;

    const system = activeSystemPrompt(projectId, "你是接口自动化测试专家，只输出 JSON。");
    const store = createCaseStore(getDb());
    const createdCases: Array<{ id: string; name: string; interfaceName: string }> = [];
    const failures: Array<{ interfaceName: string; error: string }> = [];
    let tokensUsed = 0;

    for (const iface of interfaces) {
      try {
        const out = await generateCasesForOneInterface(projectId, iface, scopes, loginView, businessDescription, config, system, store);
        createdCases.push(...out.cases);
        tokensUsed += out.tokensUsed;
      } catch (err: any) {
        failures.push({ interfaceName: String(iface.name), error: err?.message || "生成失败" });
      }
    }

    res.status(createdCases.length ? 201 : 400).json({
      ok: createdCases.length > 0,
      created: createdCases.length,
      cases: createdCases,
      failures,
      tokensUsed,
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "批量生成接口用例失败" });
  }
});

export default router;
