import { Router } from "express";
import { all, get, insert, update, remove, createId } from "../data/db.js";
import { sendAlert, renderTestMessage } from "../alert-delivery.js";

const router = Router();

/** FIX-P1-SECRET：加签密钥哨兵——GET 回传时替换为哨兵，PUT 收到哨兵表示"保持原值" */
const MASKED_SENTINEL = "__ALERT_MASKED__";

/** 安全解析 JSON 字符串，失败时回退默认值（DB 脏数据不应导致列表 500） */
function safeJsonParse(text: string, fallback: unknown): any {
  try { return JSON.parse(text); } catch { return fallback; }
}

function parseConfig(raw: unknown): Record<string, any> {
  return typeof raw === "string" ? safeJsonParse(raw, {}) : ((raw as Record<string, any>) || {});
}

/** 脱敏：config.secret 替换为哨兵（FIX-P1-SECRET：此前 GET 明文回传钉钉加签密钥） */
function maskConfig(config: Record<string, any>): Record<string, any> {
  if (!config || typeof config !== "object") return config;
  if (config.secret) return { ...config, secret: MASKED_SENTINEL };
  return config;
}

/** 还原：config.secret 为哨兵或**缺失**时保留已存密钥（与前端契约一致：前端哨兵时不回传 secret 键） */
function restoreConfig(incoming: Record<string, any>, existingConfig: Record<string, any>): Record<string, any> {
  if (!incoming || typeof incoming !== "object") return incoming;
  if (!("secret" in incoming) || String(incoming.secret ?? "") === MASKED_SENTINEL) {
    return { ...incoming, secret: existingConfig?.secret ?? (incoming.secret === MASKED_SENTINEL ? "" : incoming.secret) };
  }
  return incoming;
}

function toApi(row: Record<string, unknown>) {
  return {
    ...row,
    webhookUrl: row.webhook_url,
    testTemplate: row.test_template,
    notifyLevels: typeof row.notify_levels === "string" ? safeJsonParse(row.notify_levels, []) : (row.notify_levels || []),
    modules: typeof row.modules === "string" ? safeJsonParse(row.modules, ["ui"]) : (row.modules || ["ui"]),
    config: maskConfig(parseConfig(row.config)),
    enabled: !!row.enabled,
  };
}

/** 校验告警通道入参（FIX-P1-VALID：此前可保存"已启用 + 空 URL"的通道，永不生效且无提示） */
function validateAlertPayload(body: Record<string, any>, existing?: Record<string, any>): string | null {
  const url = String(body.webhookUrl ?? body.webhook_url ?? existing?.webhook_url ?? "").trim();
  const channel = String(body.channel ?? existing?.channel ?? "dingtalk");
  if (channel !== "email") {
    if (!url) return "Webhook URL 不能为空";
    if (!/^https?:\/\//i.test(url)) return "Webhook URL 必须以 http:// 或 https:// 开头";
  }
  const levels = body.notifyLevels ?? body.notify_levels;
  if (levels !== undefined) {
    const list = Array.isArray(levels) ? levels : safeJsonParse(String(levels), []);
    if (!Array.isArray(list) || list.length === 0) return "通知级别至少勾选一项（否则通道永远不会触发）";
  }
  return null;
}

// GET /api/alerts
router.get("/", (_req, res) => {
  res.json({ items: all("alerts").map(toApi) });
});

// POST /api/alerts
router.post("/", (req, res) => {
  const { name } = req.body;
  if (!name) { res.status(400).json({ error: "name is required" }); return; }
  const invalid = validateAlertPayload(req.body || {});
  if (invalid) { res.status(400).json({ error: invalid }); return; }
  const row = {
    id: createId(),
    name,
    channel: req.body.channel || "dingtalk",
    webhook_url: req.body.webhookUrl || req.body.webhook_url || "",
    notify_levels: JSON.stringify(req.body.notifyLevels || req.body.notify_levels || []),
    template: req.body.template || "",
    test_template: req.body.testTemplate || req.body.test_template || "",
    enabled: req.body.enabled ? 1 : 0,
    config: JSON.stringify(req.body.config || {}),
    modules: JSON.stringify(req.body.modules || ["ui"]),
  };
  insert("alerts", row);
  res.status(201).json(toApi(row));
});

// PUT /api/alerts/:id
router.put("/:id", (req, res) => {
  const existing = get("alerts", req.params.id);
  if (!existing) { res.status(404).json({ error: "not found" }); return; }
  const invalid = validateAlertPayload(req.body || {}, existing);
  if (invalid) { res.status(400).json({ error: invalid }); return; }
  const data: Record<string, unknown> = {};
  if (req.body.name !== undefined) data.name = req.body.name;
  if (req.body.channel !== undefined) data.channel = req.body.channel;
  // FIX-P1-VALID：兼容蛇形字段（此前 PUT 只认 webhookUrl，蛇形更新静默无效）
  if (req.body.webhookUrl !== undefined) data.webhook_url = req.body.webhookUrl;
  else if (req.body.webhook_url !== undefined) data.webhook_url = req.body.webhook_url;
  if (req.body.notifyLevels !== undefined) data.notify_levels = JSON.stringify(req.body.notifyLevels);
  else if (req.body.notify_levels !== undefined) data.notify_levels = JSON.stringify(req.body.notify_levels);
  if (req.body.template !== undefined) data.template = req.body.template;
  if (req.body.testTemplate !== undefined) data.test_template = req.body.testTemplate;
  if (req.body.enabled !== undefined) data.enabled = req.body.enabled ? 1 : 0;
  if (req.body.config !== undefined) {
    // FIX-P1-SECRET：入参密钥哨兵还原为已存密钥
    data.config = JSON.stringify(restoreConfig(parseConfig(req.body.config), parseConfig(existing.config)));
  }
  if (req.body.modules !== undefined) data.modules = JSON.stringify(req.body.modules);
  update("alerts", req.params.id, data);
  const updated = get("alerts", req.params.id);
  res.json(toApi(updated || {}));
});

// POST /api/alerts/:id/test
router.post("/:id/test", async (req, res) => {
  const item = get("alerts", req.params.id);
  if (!item) { res.status(404).json({ error: "not found" }); return; }
  if (!item.enabled) { res.status(400).json({ error: "该告警通道已禁用，无法发送测试消息" }); return; }

  const text = renderTestMessage(item);
  try {
    await sendAlert(item, text);
    res.json({ message: "测试消息已发送" });
  } catch (error) {
    res.status(502).json({ error: error instanceof Error ? error.message : "Webhook 请求失败" });
  }
});

// DELETE /api/alerts/:id
router.delete("/:id", (req, res) => {
  const ok = remove("alerts", req.params.id);
  if (!ok) { res.status(404).json({ error: "not found" }); return; }
  res.json({ ok: true });
});

export default router;
