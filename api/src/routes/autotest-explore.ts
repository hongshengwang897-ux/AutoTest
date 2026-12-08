/**
 * AI 智能探索（对齐 WHartTest 探索功能）
 *
 * POST /explore/preview — 解析接口文档/项目既有接口 → LLM 设计探索计划（模块分组 + 场景用例 + 步骤快照），不落库
 * POST /explore/apply   — 将计划落地：可选导入接口定义（自动创建模块），创建场景用例与步骤
 *
 * 复用：llm-client（chatComplete）/ ai-orchestrator（parseModelJson）/ api-doc-parsers（多格式文档解析）
 */
import { Router } from "express";
import type { DatabaseSync } from "node:sqlite";
import { getDb, all, insert, update } from "../data/db.js";
import { createId, now } from "../data/db-util.js";
import { chatComplete, buildChatMessages } from "../ai/llm-client.js";
import { parseModelJson } from "./ai-orchestrator.js";
import { detectImportType, parseApiDocument, stripBaseUrl, type ImportedInterface, type ImportSourceType } from "../api-doc-parsers.js";
import { createCaseStore } from "./autotest-cases.js";
import { createEntityStore } from "./autotest-api-store.js";
import { resolveSkillDirective } from "./explore-llm.js";

type Row = Record<string, any>;

const router = Router();
const pid = (req: any) => String(req.query.projectId || req.body?.projectId || "");
const MAX_CASES = 20;
const MAX_STEPS_PER_CASE = 20;

function activeLlm(db: DatabaseSync, projectId: string): Row | null {
  // entityStore 展开为 camelCase（apiUrl/apiKey/model）——直接 SQL 返回的是 snake 原始行（api_url），读 apiUrl 会永远为空
  const store = createEntityStore(db, "ai_llm_configs");
  const items = store.list(projectId).items as Row[];
  return items.find((c) => c.isActive === true || c.isActive === 1) || null;
}

async function llmJson(db: DatabaseSync, projectId: string, system: string, prompt: string): Promise<Row> {
  const config = activeLlm(db, projectId);
  if (!config) throw new Error("未配置可用 LLM（请在「AI 能力 → LLM 配置」中启用）");
  if (!String(config.apiUrl || "").trim()) throw new Error("当前启用的 LLM 配置缺少接口地址（apiUrl 为空），请先在「AI 能力 → LLM 配置」中补全");
  let completion: { content: string; tokensUsed?: number };
  try {
    completion = await chatComplete(
      { apiUrl: String(config.apiUrl || ""), apiKey: String(config.apiKey || ""), model: String(config.model || "") },
      buildChatMessages(system, [], prompt),
    );
  } catch (err: any) {
    throw new Error(`LLM 调用失败：${err?.message || err}`);
  }
  db.prepare("INSERT INTO ai_token_usage (id, project_id, created_at, updated_at, config_id, session_id, module_key, input_tokens, output_tokens, total_tokens) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .run(createId(), projectId, now(), now(), String(config.id || ""), "", "explore", 0, 0, Number(completion.tokensUsed) || 0);
  const parsed = parseModelJson(completion.content);
  if (!parsed || typeof parsed !== "object") throw new Error("模型未返回合法 JSON");
  return parsed as Row;
}

function stepKey(method: string, url: string): string {
  return `${String(method || "GET").toUpperCase()} ${String(url || "").trim()}`;
}

/** 读取项目既有接口，转为探索源（与文档解析同形） */
function existingInterfacesAsSource(projectId: string): ImportedInterface[] {
  return (all("api_interfaces") as Row[])
    .filter((i) => String(i.project_id) === projectId)
    .map((i) => {
      let body: any = {};
      try { body = JSON.parse(String(i.body || "{}")); } catch { body = {}; }
      const bodyType = body && typeof body === "object" && "type" in body ? String(body.type) : "json";
      const content = body && typeof body === "object" && "content" in body ? body.content : body;
      const parseKv = (raw: any) => { try { return JSON.parse(String(raw || "[]")); } catch { return []; } };
      return {
        name: String(i.name || "未命名接口"), moduleName: "",
        method: String(i.method || "GET").toUpperCase(), url: String(i.url || ""),
        headers: parseKv(i.headers), params: parseKv(i.params), pathParams: parseKv(i.path_params),
        bodyType: bodyType as any, body: content,
      } as ImportedInterface;
    });
}

/** 解析探索数据源：优先文档（URL / 粘贴内容），否则项目既有接口 */
async function resolveSource(projectId: string, docContent?: string, docUrl?: string, useExisting?: boolean):
  Promise<{ items: ImportedInterface[]; sourceType: ImportSourceType | null; content: string; fromDoc: boolean; freeformDoc?: string }> {
  let content = String(docContent || "").trim();
  if (docUrl) {
    const { fetch } = await import("undici");
    const resp = await fetch(String(docUrl), { signal: AbortSignal.timeout(15000) });
    if (!resp.ok) throw new Error(`文档地址请求失败：HTTP ${resp.status}`);
    content = (await resp.text()).slice(0, 2_000_000);
  }
  if (content) {
    const sourceType = detectImportType(content);
    const items = sourceType ? parseApiDocument(content, sourceType) : [];
    if (!sourceType || items.length === 0) {
      // 降级：自然语言/自由格式的接口文档（如知识库中的 Word/Markdown 描述）——全文交给 LLM 自行补全 method+url
      return { items: [], sourceType: null, content, fromDoc: true, freeformDoc: content };
    }
    return { items, sourceType, content, fromDoc: true };
  }
  if (useExisting === false) throw new Error("请提供接口文档（URL 或粘贴内容），或允许探索项目已有接口");
  const items = existingInterfacesAsSource(projectId);
  if (!items.length) throw new Error("项目下没有接口定义，也未提供接口文档");
  return { items, sourceType: null, content: "", fromDoc: false };
}

/** 接口清单压缩为 LLM 提示（控制 token） */
function compactInterfaces(items: ImportedInterface[]): Row[] {
  return items.slice(0, 60).map((item, index) => ({
    ref: stepKey(item.method, item.url),
    name: item.name,
    params: (item.params || []).filter((kv: any) => kv?.key).map((kv: any) => kv.key),
    bodyPreview: item.body ? String(JSON.stringify(item.body)).slice(0, 300) : "",
  }));
}

function toKeyValueItems(input: unknown, fallback: any[]): any[] {
  if (Array.isArray(input)) return input as any[];
  if (input && typeof input === "object") {
    return Object.entries(input as Record<string, unknown>).map(([key, value]) => ({ key, value: String(value ?? ""), enabled: true }));
  }
  return fallback;
}

/** 由接口条目构造步骤快照 interfaceData（与场景步骤格式一致） */
function snapshotFromItem(item: ImportedInterface, stripBase: boolean): Row {
  const url = stripBase ? stripBaseUrl(String(item.url || "")) : String(item.url || "");
  let body: any = { type: "none", content: null };
  if (item.body !== undefined && item.body !== null && item.body !== "") {
    body = item.bodyType === "json" ? { type: "json", content: typeof item.body === "string" ? item.body : JSON.stringify(item.body, null, 2) }
      : { type: item.bodyType || "text", content: item.body };
  }
  return {
    method: String(item.method || "GET").toUpperCase(), url,
    headers: item.headers || [], params: item.params || [], pathParams: item.pathParams || [],
    body, extract: {}, variables: {}, validators: [{ eq: ["status_code", 200] }],
    setupHooks: [], teardownHooks: [], fileIds: [],
  };
}

function normalizeInterfaceData(raw: any): Row | null {
  if (!raw || typeof raw !== "object") return null;
  const method = String(raw.method || "GET").toUpperCase();
  const url = String(raw.url || "").trim();
  if (!url) return null;
  let body: any = { type: "none", content: null };
  if (raw.body !== undefined && raw.body !== null && raw.body !== "") {
    if (typeof raw.body === "string" && raw.body.trim()) body = { type: "json", content: raw.body };
    else if (typeof raw.body === "object") body = { type: "json", content: JSON.stringify(raw.body, null, 2) };
  }
  const validators = Array.isArray(raw.validators) && raw.validators.length
    ? raw.validators.filter((v: any) => v && typeof v === "object")
    : [{ eq: ["status_code", 200] }];
  const extract = raw.extract && typeof raw.extract === "object" && !Array.isArray(raw.extract) ? raw.extract : {};
  return {
    method, url,
    headers: Array.isArray(raw.headers) ? raw.headers : toKeyValueItems(raw.headers, []),
    params: Array.isArray(raw.params) ? raw.params : toKeyValueItems(raw.params, []),
    pathParams: Array.isArray(raw.pathParams) ? raw.pathParams : [],
    body, extract,
    variables: {}, validators, setupHooks: [], teardownHooks: [], fileIds: [],
  };
}

/** 按模块名查找或创建模块（同名复用；返回是否新建） */
function ensureModule(db: DatabaseSync, projectId: string, moduleName: string): { id: string; created: boolean } {
  const name = String(moduleName || "").trim();
  if (!name) return { id: "", created: false };
  const existing = (all("api_modules") as Row[]).find((m) => String(m.project_id) === projectId && String(m.name) === name);
  if (existing) return { id: String(existing.id), created: false };
  const id = createId();
  insert("api_modules", {
    id, project_id: projectId, name, parent_id: "", level: 1,
    sort_order: (all("api_modules") as Row[]).length + 1, description: "",
    created_at: now(), updated_at: now(),
  });
  return { id, created: true };
}

/** 导入文档接口为 api_interfaces（用于“同时导入接口定义”，复用文档导入的落库模式） */
function importDocInterfaces(db: DatabaseSync, projectId: string, content: string, sourceType: ImportSourceType, idByKey: Map<string, string>): Row {
  const parsed = parseApiDocument(content, sourceType);
  let created = 0;
  let updated = 0;
  const modules = new Set<string>();
  for (const item of parsed) {
    const mod = ensureModule(db, projectId, item.moduleName || "默认分组");
    if (mod.created) modules.add(item.moduleName || "默认分组");
    modules.add(item.moduleName || "默认分组");
    const url = stripBaseUrl(String(item.url || ""));
    const key = stepKey(item.method, url);
    const row = {
      project_id: projectId, module_id: mod.id,
      name: String(item.name || "未命名接口"), type: "http",
      method: String(item.method || "GET").toUpperCase(), url,
      headers: JSON.stringify(item.headers || []), params: JSON.stringify(item.params || []),
      path_params: JSON.stringify(item.pathParams || []),
      body: JSON.stringify(item.body ? (item.bodyType === "json" ? item.body : { type: item.bodyType, content: item.body }) : {}),
      sql_method: "", sql: "", sql_params: "[]", sql_size: 0,
      status: "自测中", constraints: "{}", file_ids: "[]",
      created_at: now(), updated_at: now(),
    };
    const hit = (all("api_interfaces") as Row[]).find((i) =>
      String(i.project_id) === projectId && String(i.module_id) === mod.id &&
      String(i.method).toUpperCase() === row.method && String(i.url) === row.url);
    if (hit) {
      update("api_interfaces", String(hit.id), { name: row.name, headers: row.headers, params: row.params, path_params: row.path_params, body: row.body, updated_at: now() });
      idByKey.set(key, String(hit.id));
      updated += 1;
    } else {
      const id = createId();
      insert("api_interfaces", { id, ...row });
      idByKey.set(key, id);
      created += 1;
    }
  }
  return { created, updated, modules: [...modules], parsedCount: parsed.length };
}

const SYSTEM_PROMPT = `你是资深接口测试专家（AutoTest 探索模式）。基于给定的接口清单设计探索式测试计划：
1. 设计高价值场景用例（正常/异常/边界/鉴权与业务链路组合），每个用例 1-5 个步骤；
2. 步骤优先引用接口清单中的接口（ref = "METHOD /path"，必须与清单逐字一致）；如需清单外的补充请求，直接给出 method 与 url；
3. 为步骤设计 AutoTest 风格断言，如 {"eq":["status_code",200]}、{"eq":["data.token","期望值"]}；无断言时默认校验状态码 200；
4. 需要串联的变量用 extract 提取（{"变量名":"data.path"}），后续步骤用 {{变量名}} 或 $变量名 引用；
5. 每个用例给出 module（中文短语，作为分组标签）与 priority（P0/P1/P2）。
严格只输出 JSON，结构：
{"summary":"探索思路一句话","modules":["模块A","模块B"],"cases":[{"name":"","module":"","priority":"P0","summary":"","steps":[{"ref":"POST /api/login","method":"","url":"","name":"","headers":{},"params":{},"body":{},"assertions":[{"eq":["status_code",200]}],"extract":{"token":"data.token"}}]}]}`;

router.post("/preview", async (req, res) => {
  try {
    const projectId = pid(req);
    if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
    const { docContent, docUrl, goal, caseCount, useExisting } = req.body || {};
    const db = getDb();
    const source = await resolveSource(projectId, docContent, docUrl, useExisting !== false);
    const want = Math.min(Math.max(Number(caseCount) || 6, 1), 12);

    const skill = resolveSkillDirective(db, String(req.body?.skillId || ""));
    const skillBlock = skill ? `\n\n【用户选择的技能指令：${skill.name}】\n请在设计探索计划时遵循以下技能要求：\n${skill.content}` : "";

    // 两种来源模式：机器可解析清单（步骤 ref 引用清单） / 自然语言文档全文（LLM 自行补全 method+url）
    let plan: Row;
    if (source.freeformDoc) {
      const docText = source.freeformDoc.slice(0, 30000);
      plan = await llmJson(db, projectId, SYSTEM_PROMPT,
        `参考接口文档（自然语言格式，非机器可解析清单）——请基于文档描述自行补全每个步骤的 method 与 url（无需 ref 匹配接口清单）：\n${docText}\n\n探索目标（可空）：${String(goal || "无，按文档内容自由设计")}\n期望用例数量：约 ${want} 个（不超过 ${want}）${skillBlock}`);
    } else {
      plan = await llmJson(db, projectId, SYSTEM_PROMPT,
        `接口清单（共 ${source.items.length} 个）：\n${JSON.stringify(compactInterfaces(source.items), null, 1)}\n\n探索目标（可空）：${String(goal || "无，按接口清单自由设计")}\n期望用例数量：约 ${want} 个（不超过 ${want}）${skillBlock}`);
    }

    const cases: any[] = Array.isArray(plan.cases) ? plan.cases.slice(0, MAX_CASES) : [];
    if (!cases.length) throw new Error("模型未产出任何用例");

    const dbRows = (all("api_interfaces") as Row[]).filter((i) => String(i.project_id) === projectId);
    const dbByKey = new Map(dbRows.map((i) => [stepKey(String(i.method), String(i.url)), String(i.id)]));
    const srcByKey = new Map(source.items.map((item) => [stepKey(item.method, item.url), item]));

    const enriched = cases.map((c: any) => {
      const steps: any[] = (Array.isArray(c.steps) ? c.steps : []).slice(0, MAX_STEPS_PER_CASE).map((s: any) => {
        const ref = String(s.ref || "");
        const item = ref ? srcByKey.get(ref) : undefined;
        const base = item ? snapshotFromItem(item, true) : normalizeInterfaceData(s);
        if (!base) return null;
        // LLM 覆盖层：显式给出的 headers/params/body/断言/提取优先
        const merged = { ...base };
        if (Array.isArray(s.headers) ? s.headers.length : s.headers && Object.keys(s.headers).length) merged.headers = toKeyValueItems(s.headers, base.headers);
        if (Array.isArray(s.params) ? s.params.length : s.params && Object.keys(s.params).length) merged.params = toKeyValueItems(s.params, base.params);
        if (s.body !== undefined && s.body !== null && s.body !== "") {
          merged.body = typeof s.body === "string" ? { type: "json", content: s.body } : { type: "json", content: JSON.stringify(s.body, null, 2) };
        }
        if (Array.isArray(s.assertions) && s.assertions.length) merged.validators = s.assertions.filter((v: any) => v && typeof v === "object");
        if (s.extract && typeof s.extract === "object" && !Array.isArray(s.extract)) merged.extract = s.extract;
        return {
          name: String(s.name || `${merged.method} ${merged.url}`).slice(0, 100),
          ref: ref || stepKey(merged.method, merged.url),
          refMatched: dbByKey.has(ref || stepKey(merged.method, merged.url)),
          interfaceData: merged,
        };
      }).filter(Boolean);
      return {
        name: String(c.name || "未命名用例").slice(0, 100),
        module: String(c.module || "").slice(0, 50),
        priority: ["P0", "P1", "P2", "P3"].includes(c.priority) ? c.priority : "P2",
        summary: String(c.summary || ""),
        stepCount: steps.length,
        steps,
      };
    }).filter((c) => c.stepCount > 0);

    res.json({
      summary: String(plan.summary || ""),
      suggestedModules: Array.isArray(plan.modules) ? plan.modules.map(String).slice(0, 12) : [],
      source: { count: source.items.length, fromDoc: source.fromDoc, sourceType: source.sourceType, freeform: !!source.freeformDoc },
      cases: enriched,
      caseCount: enriched.length,
      stepCount: enriched.reduce((sum, c) => sum + c.stepCount, 0),
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "探索失败" });
  }
});

router.post("/apply", async (req, res) => {
  try {
    const projectId = pid(req);
    if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
    const db = getDb();
    const { plan, docContent, docUrl, importInterfaces } = req.body || {};
    const cases: any[] = plan && Array.isArray(plan.cases) ? plan.cases.slice(0, MAX_CASES) : [];
    if (!cases.length) { res.status(400).json({ error: "探索计划中没有用例" }); return; }

    // 可选：导入文档接口（自动创建模块），并建立 ref → 接口 id 映射
    let imported: Row | null = null;
    const idByKey = new Map<string, string>();
    if (importInterfaces) {
      let content = String(docContent || "").trim();
      if (!content && docUrl) {
        const { fetch } = await import("undici");
        const resp = await fetch(String(docUrl), { signal: AbortSignal.timeout(15000) });
        if (!resp.ok) throw new Error(`文档地址请求失败：HTTP ${resp.status}`);
        content = (await resp.text()).slice(0, 2_000_000);
      }
      const sourceType = content ? detectImportType(content) : null;
      if (sourceType) imported = importDocInterfaces(db, projectId, content, sourceType, idByKey);
      for (const i of (all("api_interfaces") as Row[]).filter((r) => String(r.project_id) === projectId)) {
        idByKey.set(stepKey(String(i.method), String(i.url)), String(i.id));
      }
    }

    const caseStore = createCaseStore(db);
    const modulesCreated = new Set<string>();
    const createdCases: Row[] = [];
    let stepTotal = 0;

    for (const c of cases) {
      const steps: any[] = (Array.isArray(c.steps) ? c.steps : []).slice(0, MAX_STEPS_PER_CASE);
      if (!String(c.name || "").trim() || !steps.length) continue;
      const created = caseStore.createScenario(projectId, {
        name: String(c.name).slice(0, 100),
        description: String(c.summary || ""),
        priority: ["P0", "P1", "P2", "P3"].includes(c.priority) ? c.priority : "P2",
        tags: c.module ? [`探索:${String(c.module).slice(0, 30)}`] : ["AI 探索"],
      });
      let stepCount = 0;
      for (const s of steps) {
        const data = normalizeInterfaceData(s?.interfaceData) || normalizeInterfaceData(s);
        if (!data) continue;
        const refKey = String(s?.ref || stepKey(data.method, data.url));
        const originId = idByKey.get(refKey) || "";
        caseStore.addScenarioStep(projectId, String(created.id), String(s?.name || `${data.method} ${data.url}`).slice(0, 100), data, originId);
        stepCount += 1;
      }
      if (!stepCount) continue; // 无有效步骤的用例不落地
      createdCases.push({ id: String(created.id), name: String(created.name), stepCount, module: String(c.module || "") });
      stepTotal += stepCount;
    }

    if (!createdCases.length) { res.status(400).json({ error: "计划中没有可落地的有效用例（步骤缺少 URL）" }); return; }

    // 本次新创建的模块（来自接口导入）
    if (imported) for (const m of imported.modules) modulesCreated.add(m);

    res.json({
      ok: true,
      caseCount: createdCases.length,
      stepCount: stepTotal,
      cases: createdCases,
      modulesCreated: [...modulesCreated],
      interfacesImported: imported ? { created: imported.created, updated: imported.updated, parsedCount: imported.parsedCount } : null,
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "落地失败" });
  }
});

export default router;
