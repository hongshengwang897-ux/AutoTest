import { Router } from "express";
import { crudRouter } from "./autotest-entities.js";
import { createEntityStore } from "./autotest-api-store.js";
import { getDb, all } from "../data/db.js";
import { now } from "../data/db-util.js";
import { startUiCaseExecution, startUiBatchExecution } from "./autotest-ui-executor.js";
import uiExploreRouter from "./autotest-ui-explore.js";

const router = Router();
const elementStore = createEntityStore(getDb(), "ui_elements");
const uiDb = getDb();
// AI 探索（preview / apply）— 独立前缀，先于通用 CRUD 注册
router.use("/explore", uiExploreRouter);

// ── FIX-F1~F4：删除级联与拦截（必须先于下方 use("/xxx", crudRouter) 注册，否则被通用 CRUD 抢先匹配） ──

/** 收集页面下的全部页面步骤 id */
function pageStepIds(pageId: string, projectId: string): string[] {
  return (uiDb.prepare("SELECT id FROM ui_page_steps WHERE page_id=? AND project_id=?").all(pageId, projectId) as any[])
    .map((r) => String(r.id));
}

/** FIX-F1：删除页面 → 级联删除页面步骤、步骤明细、引用这些步骤的用例引用行（此前全部残留成孤儿） */
router.delete("/pages/:id", (req, res) => {
  const projectId = String(req.query.projectId || req.body?.projectId || "");
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  if (!uiDb.prepare("SELECT id FROM ui_pages WHERE id=? AND project_id=?").get(req.params.id, projectId)) {
    res.status(404).json({ error: "not found" }); return;
  }
  const stepIds = pageStepIds(req.params.id, projectId);
  uiDb.exec("BEGIN");
  try {
    for (const sid of stepIds) {
      uiDb.prepare("DELETE FROM ui_page_step_details WHERE page_step_id=?").run(sid);
      uiDb.prepare("DELETE FROM ui_case_step_details WHERE page_step_id=?").run(sid);
      uiDb.prepare("DELETE FROM ui_page_steps WHERE id=?").run(sid);
    }
    uiDb.prepare("DELETE FROM ui_pages WHERE id=? AND project_id=?").run(req.params.id, projectId);
    uiDb.exec("COMMIT");
  } catch (err) {
    try { uiDb.exec("ROLLBACK"); } catch { /* 事务未激活 */ }
    throw err;
  }
  res.json({ ok: true, cascadedPageSteps: stepIds.length });
});

// FIX-F2：删除页面步骤 → 级联删除步骤明细与用例引用行
router.delete("/page-steps/:id", (req, res) => {
  const projectId = String(req.query.projectId || req.body?.projectId || "");
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  if (!uiDb.prepare("SELECT id FROM ui_page_steps WHERE id=? AND project_id=?").get(req.params.id, projectId)) {
    res.status(404).json({ error: "not found" }); return;
  }
  uiDb.exec("BEGIN");
  try {
    uiDb.prepare("DELETE FROM ui_page_step_details WHERE page_step_id=?").run(req.params.id);
    uiDb.prepare("DELETE FROM ui_case_step_details WHERE page_step_id=?").run(req.params.id);
    uiDb.prepare("DELETE FROM ui_page_steps WHERE id=? AND project_id=?").run(req.params.id, projectId);
    uiDb.exec("COMMIT");
  } catch (err) {
    try { uiDb.exec("ROLLBACK"); } catch { /* 事务未激活 */ }
    throw err;
  }
  res.json({ ok: true });
});

// FIX-F3：删除 UI 用例 → 级联删除用例引用步骤明细（执行记录保留作历史）
router.delete("/testcases/:id", (req, res) => {
  const projectId = String(req.query.projectId || req.body?.projectId || "");
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  if (!uiDb.prepare("SELECT id FROM ui_testcases WHERE id=? AND project_id=?").get(req.params.id, projectId)) {
    res.status(404).json({ error: "not found" }); return;
  }
  uiDb.exec("BEGIN");
  try {
    uiDb.prepare("DELETE FROM ui_case_step_details WHERE test_case_id=? AND project_id=?").run(req.params.id, projectId);
    uiDb.prepare("DELETE FROM ui_testcases WHERE id=? AND project_id=?").run(req.params.id, projectId);
    uiDb.exec("COMMIT");
  } catch (err) {
    try { uiDb.exec("ROLLBACK"); } catch { /* 事务未激活 */ }
    throw err;
  }
  res.json({ ok: true });
});

// FIX-F4：删除 UI 模块 → 有子模块/页面/用例时拦截（对齐 APP 侧行为，此前静默删除产生悬空引用）
router.delete("/modules/:id", (req, res) => {
  const projectId = String(req.query.projectId || req.body?.projectId || "");
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  if (!uiDb.prepare("SELECT id FROM ui_modules WHERE id=? AND project_id=?").get(req.params.id, projectId)) {
    res.status(404).json({ error: "not found" }); return;
  }
  const childModules = uiDb.prepare("SELECT COUNT(*) AS n FROM ui_modules WHERE parent_id=? AND project_id=?").get(req.params.id, projectId) as { n: number };
  const pages = uiDb.prepare("SELECT COUNT(*) AS n FROM ui_pages WHERE module_id=? AND project_id=?").get(req.params.id, projectId) as { n: number };
  const testcases = uiDb.prepare("SELECT COUNT(*) AS n FROM ui_testcases WHERE module_id=? AND project_id=?").get(req.params.id, projectId) as { n: number };
  if (childModules.n > 0) { res.status(400).json({ error: `该模块下有 ${childModules.n} 个子模块，请先删除或移动` }); return; }
  if (pages.n > 0) { res.status(400).json({ error: `该模块下有 ${pages.n} 个页面，请先删除或移动` }); return; }
  if (testcases.n > 0) { res.status(400).json({ error: `该模块下有 ${testcases.n} 条用例，请先删除或移动` }); return; }
  uiDb.prepare("DELETE FROM ui_modules WHERE id=? AND project_id=?").run(req.params.id, projectId);
  res.json({ ok: true });
});

// FIX-F5b：单条删除元素 → 被页面步骤引用时拒绝（与批量删除的跳过保护对齐，此前单删无检查产生悬空 element_id）
router.delete("/elements/:id", (req, res) => {
  const projectId = String(req.query.projectId || req.body?.projectId || "");
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  const referenced = uiDb.prepare(
    "SELECT COUNT(*) AS n FROM ui_page_step_details WHERE element_id=? AND project_id=?"
  ).get(req.params.id, projectId) as { n: number };
  if (referenced.n > 0) {
    res.status(400).json({ error: `该元素被 ${referenced.n} 个页面步骤引用，请先解除引用或使用批量删除（自动跳过）` }); return;
  }
  uiDb.prepare("DELETE FROM ui_elements WHERE id=? AND project_id=?").run(req.params.id, projectId);
  res.json({ ok: true });
});

// ── 通用 CRUD 挂载（删除类专属路由已在上方注册） ──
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

const pid = (req: any) => String(req.query.projectId || req.body?.projectId || "");

// FIX-D1: UI 执行列表轻量查询（?light=1）——报告中心等列表场景只拉标量列，
// 剔除 step_results / screenshots / trace_data / environment / log / error_message 等重列；
// 完整数据由前端用 GET /executions/:id 按需获取。非 light 请求走 next() 落回下方通用 CRUD（行为不变）。
const UI_EXECUTION_LIGHT_COLUMNS = [
  "id", "project_id", "source_id", "source_table", "created_at", "updated_at",
  "batch_id", "test_case_id", "executor", "status", "trigger_type",
  "video_path", "trace_path", "start_time", "end_time", "duration",
] as const;
const toCamel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
router.get("/executions", (req, res, next) => {
  if (String(req.query.light || "") !== "1") { next(); return; }
  const projectId = pid(req);
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  const rows = getDb()
    .prepare(`SELECT ${UI_EXECUTION_LIGHT_COLUMNS.join(", ")} FROM ui_executions WHERE project_id=?`)
    .all(projectId) as Record<string, any>[];
  const items = rows.map((row) => {
    const item: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) item[toCamel(k)] = v;
    return item;
  });
  res.json({ items, total: items.length });
});
router.use("/executions", crudRouter("ui_executions"));

// 别名：前端 service 的 uiCaseStepDetails 指向 /testcases-case-steps，与 /case-step-details 同源同表
router.use("/testcases-case-steps", crudRouter("ui_case_step_details"));

// ── 环境配置（专用路由：响应中脱敏敏感字段） ──

const envConfigStore = createEntityStore(getDb(), "ui_env_configs");
const SECRET_KEY = /password|passwd|pwd|token|secret|credential/i;
/**
 * 脱敏标记使用纯 ASCII，避免不同终端/浏览器编码把 • 转成别的字符导致回显还原失败。
 * 前端原样回传该标记即表示「保持原值不变」。
 */
const MASK = "__AUTOTEST_SECRET__";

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
  const projectId = pid(req);
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  const { items, total } = envConfigStore.list(projectId);
  res.json({ items: items.map(sanitizeEnvConfig), total });
});
router.get("/env-configs/:id", (req, res) => {
  const projectId = pid(req);
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  const item = envConfigStore.get(projectId, req.params.id);
  if (!item) { res.status(404).json({ error: "not found" }); return; }
  res.json(sanitizeEnvConfig(item));
});
router.post("/env-configs", (req, res) => {
  const projectId = pid(req);
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  res.status(201).json(sanitizeEnvConfig(envConfigStore.create({ ...(req.body || {}), projectId })));
});
router.put("/env-configs/:id", (req, res) => {
  const projectId = pid(req);
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  const existing = envConfigStore.get(projectId, req.params.id);
  if (!existing) { res.status(404).json({ error: "not found" }); return; }
  const body = { ...(req.body || {}) };
  // 掩码值表示「保持原值不变」
  if (body.mysqlConfig) body.mysqlConfig = unmaskIncoming(body.mysqlConfig, existing.mysqlConfig);
  if (body.extraConfig) body.extraConfig = unmaskIncoming(body.extraConfig, existing.extraConfig);
  res.json(sanitizeEnvConfig(envConfigStore.update(projectId, req.params.id, body)));
});
router.delete("/env-configs/:id", (req, res) => {
  const projectId = pid(req);
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  if (!envConfigStore.remove(projectId, req.params.id)) { res.status(404).json({ error: "not found" }); return; }
  res.json({ ok: true });
});

// ── 运行端点 ──

/** POST /testcases/:id/run — 后台执行单个 UI 用例，立即返回 executionId（status=1 执行中） */
router.post("/testcases/:id/run", (req, res) => {
  const db = getDb();
  const projectId = pid(req);
  const id = req.params.id;
  const caseRow = db.prepare("SELECT * FROM ui_testcases WHERE id=? AND project_id=?").get(id, projectId) as Record<string, any> | undefined;
  if (!caseRow) { res.status(404).json({ error: "not found" }); return; }
  const envConfigId = String(req.body?.environmentConfigId || caseRow.env_config_id || "");
  const execution = startUiCaseExecution(db, projectId, id, {
    envConfigId,
    triggerType: "manual",
    browserType: String(req.body?.browserType || "chromium"),
    headless: req.body?.headless !== false,
    failFast: !!req.body?.failFast,
  });
  res.json({ executionId: execution.id, status: execution.status });
});

/** POST /batch-run — 批量执行，立即返回 batchId；全部用例终态后回写批次统计 */
router.post("/batch-run", (req, res) => {
  const db = getDb();
  const projectId = pid(req);
  const name = String(req.body?.name || "批量执行");
  const caseIds: string[] = Array.isArray(req.body?.caseIds) ? req.body.caseIds.map(String) : [];
  if (!caseIds.length) { res.status(400).json({ error: "caseIds 不能为空" }); return; }
  const batch = startUiBatchExecution(db, projectId, name, caseIds, {
    envConfigId: String(req.body?.environmentConfigId || ""),
    triggerType: "manual",
    browserType: String(req.body?.browserType || "chromium"),
    headless: req.body?.headless !== false,
    failFast: !!req.body?.failFast,
    concurrency: Number(req.body?.concurrency) || 1,
  });
  res.json({ batchId: batch.id, total: caseIds.length, status: batch.status });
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
