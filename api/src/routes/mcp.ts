/**
 * MCP 集成 — 远程服务管理、工具发现同步、HITL 审批门禁（对齐 WHartTest mcp_tools app）
 *
 * HITL = Human-In-The-Loop 人工审批：标记需审批的工具在调用前生成审批请求，
 * 状态 pending → approved/rejected，仅 approved 才真正放行调用；过期自动失效。
 */
import { Router } from "express";
import type { DatabaseSync } from "node:sqlite";
import { getDb } from "../data/db.js";
import { createId, now } from "../data/db-util.js";
import { McpClient, effectiveRequireHitl, type McpTool } from "../mcp/mcp-client.js";

type Row = Record<string, any>;
type Pid = (req: any) => string;

const TRANSPORTS = ["streamable-http", "sse"] as const;
const HITL_TTL_MIN = 30;

function configApi(row: Row): Row {
  let headers: Row = {};
  let hitlTools: string[] = [];
  try { headers = JSON.parse(String(row.headers || "{}")); } catch { headers = {}; }
  try { hitlTools = JSON.parse(String(row.hitl_tools || "[]")); } catch { hitlTools = []; }
  return {
    id: String(row.id), name: String(row.name || ""), url: String(row.url || ""),
    transport: String(row.transport || "streamable-http"),
    headers: maskHeaders(headers), isMasked: true,
    rawHeaders: Object.keys(headers),
    isActive: !!Number(row.is_active ?? 1),
    requireHitl: !!Number(row.require_hitl ?? 0),
    hitlTools, toolCount: Number(row.tool_count) || 0,
    createdAt: String(row.created_at || ""), updatedAt: String(row.updated_at || ""),
  };
}

/** 回显时脱敏 Authorization / X-Api-Key 类请求头（与 index.ts SENSITIVE_HEADERS 口径一致） */
function maskHeaders(headers: Row): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(headers)) {
    const lower = k.toLowerCase();
    out[k] = ["authorization", "x-api-key", "proxy-authorization", "cookie"].includes(lower) ? "***" : v;
  }
  return out;
}

function toolApi(row: Row): Row {
  let schema: Row = {};
  try { schema = JSON.parse(String(row.input_schema || "{}")); } catch { schema = {}; }
  return {
    id: String(row.id), configId: String(row.config_id || ""), name: String(row.name || ""),
    description: String(row.description || ""), inputSchema: schema,
    requireHitl: Number(row.require_hitl ?? -1), syncedAt: String(row.synced_at || ""),
  };
}

function requestApi(row: Row): Row {
  let args: Row = {};
  try { args = JSON.parse(String(row.arguments || "{}")); } catch { args = {}; }
  return {
    id: String(row.id), configId: String(row.config_id || ""), toolName: String(row.tool_name || ""),
    arguments: args, status: String(row.status || "pending"), resolvedBy: String(row.resolved_by || ""),
    resolvedAt: String(row.resolved_at || ""), expiresAt: String(row.expires_at || ""),
    createdAt: String(row.created_at || ""),
  };
}

/** 过期审批请求批量失效 */
function expireStaleRequests(db: DatabaseSync): void {
  db.prepare("UPDATE mcp_hitl_requests SET status='expired', updated_at=? WHERE status='pending' AND expires_at<>'' AND expires_at < ?")
    .run(now(), now());
}

/** 解析配置行的 headers JSON（失败回退空对象） */
function resolveHeaders(row: Row): Row {
  try { const h = JSON.parse(String(row.headers || "{}")); return (h && typeof h === "object") ? h : {}; } catch { return {}; }
}

/** 判定某工具是否需要 HITL 审批 */
function needsHitlGate(db: DatabaseSync, configRow: Row, toolName: string): boolean {
  const toolRow = db.prepare("SELECT * FROM mcp_tools WHERE config_id=? AND name=?").get(String(configRow.id), toolName) as Row | undefined;
  let serverHitlTools: string[] = [];
  try { serverHitlTools = JSON.parse(String(configRow.hitl_tools || "[]")); } catch { serverHitlTools = []; }
  return effectiveRequireHitl(
    toolRow ? Number(toolRow.require_hitl ?? -1) : -1,
    !!Number(configRow.require_hitl ?? 0),
    serverHitlTools, toolName,
  );
}

/** 创建 HITL 审批请求（30 分钟过期），返回 requestId */
function createHitlRequest(db: DatabaseSync, projectId: string, configId: string, toolName: string, args: Row): string {
  const reqId = createId();
  const expires = new Date(Date.now() + HITL_TTL_MIN * 60000).toISOString();
  db.prepare("INSERT INTO mcp_hitl_requests (id, project_id, created_at, updated_at, config_id, tool_name, arguments, status, expires_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(reqId, projectId, now(), now(), configId, toolName, JSON.stringify(args), "pending", expires);
  return reqId;
}

/** 实际执行 MCP 工具调用（initialize → callTool） */
async function executeToolCall(configRow: Row, toolName: string, args: Row): Promise<Record<string, unknown>> {
  const client = new McpClient({ url: String(configRow.url), headers: resolveHeaders(configRow), timeoutMs: 60000 });
  await client.initialize();
  return { hitlRequired: false, toolName, result: await client.callTool(toolName, args) };
}

/** MCP 配置 CRUD 子路由 */
function configRoutes(db: DatabaseSync, pid: Pid): Router {
  const router = Router();
  router.get("/configs", (req, res) => {
    // FIX-P2-PROJECT：按项目隔离（此前全量返回，项目 B 可见/可删项目 A 的 MCP 配置）
    const projectId = pid(req);
    if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
    const rows = db.prepare(
      `SELECT m.*, (SELECT COUNT(*) FROM mcp_tools t WHERE t.config_id=m.id) AS tool_count
       FROM mcp_configs m WHERE m.project_id=? ORDER BY m.created_at DESC`,
    ).all(projectId) as Row[];
    res.json({ items: rows.map(configApi), total: rows.length });
  });

  router.post("/configs", (req, res) => {
    const name = String(req.body?.name || "").trim();
    const url = String(req.body?.url || "").trim();
    if (!name || !url) { res.status(400).json({ error: "name 与 url 必填" }); return; }
    const headers = (req.body?.headers && typeof req.body.headers === "object" && !Array.isArray(req.body.headers)) ? req.body.headers : {};
    const transport = TRANSPORTS.includes(String(req.body?.transport) as any) ? String(req.body.transport) : "streamable-http";
    const hitlTools: string[] = Array.isArray(req.body?.hitlTools) ? req.body.hitlTools.map(String) : [];
    const id = createId();
    try {
      db.prepare("INSERT INTO mcp_configs (id, project_id, created_at, updated_at, name, url, transport, headers, is_active, require_hitl, hitl_tools) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
        .run(id, pid(req), now(), now(), name, url, transport, JSON.stringify(headers), req.body?.isActive === false ? 0 : 1,
          // FIX-P1-HITL：默认开启人工审批（此前默认 0 = 全部工具免审批直接执行）；显式传 requireHitl:false 才关闭
          req.body?.requireHitl === false ? 0 : 1, JSON.stringify(hitlTools));
    } catch (err: any) {
      if (String(err?.message || "").includes("UNIQUE")) { res.status(400).json({ error: `MCP 名称「${name}」已存在` }); return; }
      throw err;
    }
    res.status(201).json(configApi(db.prepare("SELECT * FROM mcp_configs WHERE id=?").get(id) as Row));
  });

  router.put("/configs/:id", (req, res) => {
    const row = db.prepare("SELECT * FROM mcp_configs WHERE id=?").get(req.params.id) as Row | undefined;
    if (!row) { res.status(404).json({ error: "not found" }); return; }
    const sets: string[] = ["updated_at=?"]; const params: any[] = [now()];
    const b = req.body || {};
    if (b.name !== undefined) { sets.push("name=?"); params.push(String(b.name)); }
    if (b.url !== undefined) { sets.push("url=?"); params.push(String(b.url)); }
    if (b.transport !== undefined) { sets.push("transport=?"); params.push(TRANSPORTS.includes(String(b.transport) as any) ? String(b.transport) : "streamable-http"); }
    if (b.headers !== undefined) {
      // FIX-P1-SECRET：GET 回显把 Authorization 等脱敏为 "***"；PUT 若原样回传 "***" 会覆盖真实密钥。
      // 这里按 key 还原：入参值为 "***" 且原配置存在同名头时，保留原值。
      let oldHeaders: Row = {};
      try { oldHeaders = JSON.parse(String(row.headers || "{}")); } catch { oldHeaders = {}; }
      const incoming = (typeof b.headers === "object" && b.headers) ? b.headers : {};
      const merged: Row = {};
      for (const [k, v] of Object.entries(incoming)) {
        merged[k] = v === "***" && oldHeaders[k] !== undefined ? oldHeaders[k] : v;
      }
      sets.push("headers=?"); params.push(JSON.stringify(merged));
    }
    if (b.isActive !== undefined) { sets.push("is_active=?"); params.push(b.isActive ? 1 : 0); }
    if (b.requireHitl !== undefined) { sets.push("require_hitl=?"); params.push(b.requireHitl ? 1 : 0); }
    if (b.hitlTools !== undefined) { sets.push("hitl_tools=?"); params.push(JSON.stringify(Array.isArray(b.hitlTools) ? b.hitlTools.map(String) : [])); }
    params.push(String(row.id));
    db.prepare(`UPDATE mcp_configs SET ${sets.join(",")} WHERE id=?`).run(...params);
    res.json(configApi(db.prepare("SELECT * FROM mcp_configs WHERE id=?").get(String(row.id)) as Row));
  });

  router.delete("/configs/:id", (req, res) => {
    db.prepare("DELETE FROM mcp_tools WHERE config_id=?").run(req.params.id);
    db.prepare("DELETE FROM mcp_hitl_requests WHERE config_id=?").run(req.params.id);
    const changes = db.prepare("DELETE FROM mcp_configs WHERE id=?").run(req.params.id).changes;
    if (!changes) { res.status(404).json({ error: "not found" }); return; }
    res.json({ ok: true });
  });

  return router;
}

/** 工具发现同步 + 工具列表 子路由 */
function syncRoutes(db: DatabaseSync): Router {
  const router = Router();
  router.post("/configs/:id/sync", async (req, res) => {
    const row = db.prepare("SELECT * FROM mcp_configs WHERE id=?").get(req.params.id) as Row | undefined;
    if (!row) { res.status(404).json({ error: "not found" }); return; }
    const client = new McpClient({ url: String(row.url), headers: resolveHeaders(row), timeoutMs: 30000 });
    let tools: McpTool[];
    try {
      await client.initialize();
      tools = await client.listTools();
    } catch (err: any) {
      res.status(502).json({ error: err?.message || "MCP 连接失败" });
      return;
    }
    db.prepare("DELETE FROM mcp_tools WHERE config_id=?").run(String(row.id));
    const insert = db.prepare("INSERT INTO mcp_tools (id, project_id, created_at, updated_at, config_id, name, description, input_schema, require_hitl, synced_at) VALUES (?,?,?,?,?,?,?,?,?,?)");
    for (const t of tools) insert.run(createId(), String(row.project_id || ""), now(), now(), String(row.id), t.name, t.description, JSON.stringify(t.inputSchema), -1, now());
    res.json({ ok: true, count: tools.length, tools: tools.map((t) => ({ name: t.name, description: t.description })) });
  });

  router.get("/configs/:id/tools", (req, res) => {
    const rows = db.prepare("SELECT * FROM mcp_tools WHERE config_id=? ORDER BY name ASC").all(req.params.id) as Row[];
    res.json({ items: rows.map(toolApi), total: rows.length });
  });

  return router;
}

/** HITL 审批队列 子路由 */
function hitlRoutes(db: DatabaseSync): Router {
  const router = Router();
  router.get("/requests", (req, res) => {
    expireStaleRequests(db);
    const status = String(req.query.status || "pending");
    const rows = (status === "all"
      ? db.prepare("SELECT * FROM mcp_hitl_requests ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC LIMIT 200").all()
      : db.prepare("SELECT * FROM mcp_hitl_requests WHERE status=? ORDER BY created_at DESC LIMIT 200").all(status)) as Row[];
    res.json({ items: rows.map(requestApi), total: rows.length });
  });

  router.post("/requests/:id/resolve", (req, res) => {
    const decision = String(req.body?.decision || "");
    if (!["approved", "rejected"].includes(decision)) { res.status(400).json({ error: "decision 必须是 approved/rejected" }); return; }
    const row = db.prepare("SELECT * FROM mcp_hitl_requests WHERE id=?").get(req.params.id) as Row | undefined;
    if (!row) { res.status(404).json({ error: "not found" }); return; }
    if (String(row.status) !== "pending") { res.status(400).json({ error: `该请求已处理（${row.status}）` }); return; }
    db.prepare("UPDATE mcp_hitl_requests SET status=?, resolved_by=?, resolved_at=?, updated_at=? WHERE id=?")
      .run(decision, String(req.body?.resolvedBy || "user"), now(), now(), req.params.id);
    res.json({ ok: true, status: decision });
  });

  return router;
}

/** 工具调用（带 HITL 门禁）子路由 */
function callRoutes(db: DatabaseSync, pid: Pid): Router {
  const router = Router();
  router.post("/configs/:id/tools/:toolName/call", async (req, res) => {
    const configRow = db.prepare("SELECT * FROM mcp_configs WHERE id=?").get(req.params.id) as Row | undefined;
    if (!configRow) { res.status(404).json({ error: "MCP 配置不存在" }); return; }
    if (!Number(configRow.is_active)) { res.status(400).json({ error: "该 MCP 服务器已停用" }); return; }
    const toolName = req.params.toolName;
    const args: Row = (req.body?.arguments && typeof req.body.arguments === "object") ? req.body.arguments : {};

    if (needsHitlGate(db, configRow, toolName)) {
      expireStaleRequests(db);
      // 审批一次性消费：仅当存在与本请求 arguments 完全一致的 approved 记录时放行，
      // 放行后立即标记 consumed，避免「审批一次 = 永久以任意参数调用」的绕过。
      const approved = db.prepare("SELECT * FROM mcp_hitl_requests WHERE config_id=? AND tool_name=? AND status='approved' AND arguments=? ORDER BY resolved_at DESC LIMIT 1")
        .get(String(configRow.id), toolName, JSON.stringify(args)) as Row | undefined;
      if (!approved) {
        const reqId = createHitlRequest(db, pid(req), String(configRow.id), toolName, args);
        res.status(202).json({
          hitlRequired: true, requestId: reqId, toolName, arguments: args,
          message: `工具「${toolName}」需人工审批，已创建审批请求（${HITL_TTL_MIN} 分钟内有效）`,
        });
        return;
      }
      db.prepare("UPDATE mcp_hitl_requests SET status='consumed', updated_at=? WHERE id=?").run(now(), String(approved.id));
    }

    try {
      res.json(await executeToolCall(configRow, toolName, args));
    } catch (err: any) {
      res.status(502).json({ error: err?.message || "MCP 工具调用失败" });
    }
  });
  return router;
}

export function createMcpRouter(dbOverride?: DatabaseSync): Router {
  const router = Router();
  const db = dbOverride ?? getDb();
  const pid: Pid = (req) => String(req.query.projectId || req.body?.projectId || "");
  router.use(configRoutes(db, pid));
  router.use(syncRoutes(db));
  router.use(hitlRoutes(db));
  router.use(callRoutes(db, pid));
  return router;
}
