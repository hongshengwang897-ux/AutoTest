import { Router } from "express";
import { crudRouter } from "./wharttest-entities.js";
import { createEntityStore } from "./wharttest-api-store.js";
import { getDb, all } from "../data/db.js";
import { now } from "../data/db-util.js";
import { runUiCase } from "./wharttest-ui-runner.js";

const router = Router();
const elementStore = createEntityStore(getDb(), "ui_elements");
router.use("/modules", crudRouter("ui_modules"));
router.use("/pages", crudRouter("ui_pages"));
// 批量删除需先于通用 CRUD 注册（避免被 /elements/:id 拦截）
router.post("/elements/batch-delete", (req, res) => {
  const projectId = String(req.query.projectId || req.body?.projectId || "");
  const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
  if (!ids.length) { res.status(400).json({ error: "请选择要删除的元素" }); return; }
  // 被页面步骤引用的元素跳过
  const referenced = new Set(
    (all("ui_page_step_details") as any[])
      .filter((d) => String(d.project_id) === projectId && d.element_id)
      .map((d) => String(d.element_id))
  );
  const deleted: string[] = [];
  const skipped: string[] = [];
  for (const id of ids) {
    if (referenced.has(id)) { skipped.push(id); continue; }
    if (elementStore.remove(projectId, id)) deleted.push(id);
  }
  res.json({ ok: true, deleted: deleted.length, deleted_ids: deleted, skipped: skipped.length, skipped_ids: skipped });
});
router.use("/elements", crudRouter("ui_elements"));
router.use("/page-steps", crudRouter("ui_page_steps"));
router.use("/page-step-details", crudRouter("ui_page_step_details"));
router.use("/testcases", crudRouter("ui_testcases"));
router.use("/case-step-details", crudRouter("ui_case_step_details"));
router.use("/public-data", crudRouter("ui_public_data"));
router.use("/auth-states", crudRouter("ui_auth_states"));
router.use("/actuators", crudRouter("ui_actuators"));
router.use("/batch-executions", crudRouter("ui_batch_executions"));
router.use("/executions", crudRouter("ui_executions"));

const pid = (req: any) => String(req.query.projectId || req.body?.projectId || "");

// 别名：前端 service 的 uiCaseStepDetails 指向 /testcases-case-steps，与 /case-step-details 同源同表
router.use("/testcases-case-steps", crudRouter("ui_case_step_details"));

// ── 环境配置（专用路由：响应中脱敏敏感字段） ──

const envConfigStore = createEntityStore(getDb(), "ui_env_configs");
const SECRET_KEY = /password|passwd|pwd|token|secret|credential/i;
/**
 * 脱敏标记使用纯 ASCII，避免不同终端/浏览器编码把 • 转成别的字符导致回显还原失败。
 * 前端原样回传该标记即表示「保持原值不变」。
 */
const MASK = "__WHART_SECRET__";

/** 深拷贝并把敏感键的值替换为脱敏标记 */
function maskSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(maskSecrets);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SECRET_KEY.test(k) && typeof v === "string" && v ? MASK : maskSecrets(v);
    }
    return out;
  }
  return value;
}

/** 脱敏环境配置响应：mysql_config / extra_config 中的敏感键 */
function sanitizeEnvConfig(item: any) {
  if (!item) return item;
  const masked = maskSecrets({ mysqlConfig: item.mysqlConfig ?? {}, extraConfig: item.extraConfig ?? {} }) as any;
  return { ...item, mysqlConfig: masked.mysqlConfig, extraConfig: masked.extraConfig };
}

/** 写入时把掩码值还原为「不修改原值」 */
function unmaskIncoming(value: unknown, original: unknown): unknown {
  if (Array.isArray(value)) return value.map((v, i) => unmaskIncoming(v, (original as any[])?.[i]));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const prev = (original as Record<string, unknown>)?.[k];
      out[k] = v === MASK && typeof prev === "string" ? prev : unmaskIncoming(v, prev);
    }
    return out;
  }
  return value;
}

router.get("/env-configs", (req, res) => {
  const { items, total } = envConfigStore.list(pid(req));
  res.json({ items: items.map(sanitizeEnvConfig), total });
});
router.get("/env-configs/:id", (req, res) => {
  const item = envConfigStore.get(pid(req), req.params.id);
  if (!item) { res.status(404).json({ error: "not found" }); return; }
  res.json(sanitizeEnvConfig(item));
});
router.post("/env-configs", (req, res) => {
  res.status(201).json(sanitizeEnvConfig(envConfigStore.create(req.body || {})));
});
router.put("/env-configs/:id", (req, res) => {
  const existing = envConfigStore.get(pid(req), req.params.id);
  if (!existing) { res.status(404).json({ error: "not found" }); return; }
  const body = { ...(req.body || {}) };
  // 掩码值表示「保持原值不变」
  if (body.mysqlConfig) body.mysqlConfig = unmaskIncoming(body.mysqlConfig, existing.mysqlConfig);
  if (body.extraConfig) body.extraConfig = unmaskIncoming(body.extraConfig, existing.extraConfig);
  res.json(sanitizeEnvConfig(envConfigStore.update(pid(req), req.params.id, body)));
});
router.delete("/env-configs/:id", (req, res) => {
  if (!envConfigStore.remove(pid(req), req.params.id)) { res.status(404).json({ error: "not found" }); return; }
  res.json({ ok: true });
});

// ── 运行端点 ──

/** POST /testcases/:id/run — 执行单个 UI 用例，产出一条 ui_executions 行 */
router.post("/testcases/:id/run", (req, res) => {
  const db = getDb();
  const projectId = pid(req);
  const id = req.params.id;
  const caseRow = db.prepare("SELECT * FROM ui_testcases WHERE id=? AND project_id=?").get(id, projectId) as Record<string, any> | undefined;
  if (!caseRow) { res.status(404).json({ error: "not found" }); return; }
  let envConfig: unknown = {};
  const envConfigId = String(req.body?.environmentConfigId || caseRow.env_config_id || "");
  if (envConfigId) {
    envConfig = db.prepare("SELECT * FROM ui_env_configs WHERE id=? AND project_id=?").get(envConfigId, projectId) || {};
  }
  // TODO(SP5+): 接入 case-execution 引擎真实执行；当前为 dry-run 装配 + 记录层
  const execution = runUiCase(db, projectId, id, { envConfig, triggerType: "manual" });
  res.json({ executionId: execution.id, status: execution.status });
});

/** POST /batch-run — 批量执行多个用例，产出 ui_batch_executions + 关联 ui_executions */
router.post("/batch-run", (req, res) => {
  const db = getDb();
  const projectId = pid(req);
  const name = String(req.body?.name || "批量执行");
  const caseIds: string[] = Array.isArray(req.body?.caseIds) ? req.body.caseIds.map(String) : [];
  const batchStore = createEntityStore(db, "ui_batch_executions");
  const batch = batchStore.create({
    projectId, name,
    totalCases: caseIds.length, passedCases: 0, failedCases: 0,
    status: 0, triggerType: "manual", startTime: now(),
  });
  let passed = 0;
  let failed = 0;
  for (const cid of caseIds) {
    const caseRow = db.prepare("SELECT * FROM ui_testcases WHERE id=? AND project_id=?").get(cid, projectId) as Record<string, any> | undefined;
    if (!caseRow) { failed += 1; continue; }
    runUiCase(db, projectId, cid, { batchId: batch.id, triggerType: "manual" });
    passed += 1; // dry-run 恒成功
  }
  batchStore.update(projectId, batch.id, {
    status: 4, passedCases: passed, failedCases: failed,
    totalCases: caseIds.length, endTime: now(),
  });
  res.json({ batchId: batch.id, passed, failed, total: caseIds.length });
});

// ── 执行机注册 / 心跳 ──

/** POST /actuators/register — 按 name upsert 执行机 */
router.post("/actuators/register", (req, res) => {
  const db = getDb();
  const projectId = pid(req);
  const name = String(req.body?.name || "");
  if (!name) { res.status(400).json({ error: "name required" }); return; }
  const store = createEntityStore(db, "ui_actuators");
  const existing = (store.list(projectId).items as Record<string, any>[]).find((a) => a.name === name);
  const row = existing ? store.update(projectId, existing.id, req.body || {}) : store.create({ ...(req.body || {}), projectId });
  res.json(row);
});

/** POST /actuators/:id/heartbeat — 更新心跳与忙时槽位 */
router.post("/actuators/:id/heartbeat", (req, res) => {
  const db = getDb();
  const projectId = pid(req);
  const store = createEntityStore(db, "ui_actuators");
  const row = store.update(projectId, req.params.id, {
    lastHeartbeat: now(),
    busySlots: Number(req.body?.busySlots ?? 0),
  });
  if (!row) { res.status(404).json({ error: "not found" }); return; }
  res.json(row);
});

/** GET /executions/:id/trace — 返回执行 Trace（步骤时间线 + 日志） */
router.get("/executions/:id/trace", (req, res) => {
  const db = getDb();
  const projectId = pid(req);
  const row = db.prepare("SELECT * FROM ui_executions WHERE id=? AND project_id=?").get(req.params.id, projectId) as Record<string, any> | undefined;
  if (!row) { res.status(404).json({ error: "not found" }); return; }
  let parsed: unknown = {};
  try { parsed = JSON.parse(String(row.trace_data || "{}")); } catch { parsed = {}; }
  res.json({ traceData: JSON.stringify(parsed), log: String(row.log || "") });
});

export default router;
