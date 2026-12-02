import { Router } from "express";
import { crudRouter } from "./wharttest-entities.js";
import { createEntityStore } from "./wharttest-api-store.js";
import { getDb } from "../data/db.js";
import { now } from "../data/db-util.js";
import { runUiCase } from "./wharttest-ui-runner.js";

const router = Router();
router.use("/modules", crudRouter("ui_modules"));
router.use("/pages", crudRouter("ui_pages"));
router.use("/elements", crudRouter("ui_elements"));
router.use("/page-steps", crudRouter("ui_page_steps"));
router.use("/page-step-details", crudRouter("ui_page_step_details"));
router.use("/testcases", crudRouter("ui_testcases"));
router.use("/case-step-details", crudRouter("ui_case_step_details"));
router.use("/public-data", crudRouter("ui_public_data"));
router.use("/env-configs", crudRouter("ui_env_configs"));
router.use("/auth-states", crudRouter("ui_auth_states"));
router.use("/actuators", crudRouter("ui_actuators"));
router.use("/batch-executions", crudRouter("ui_batch_executions"));
router.use("/executions", crudRouter("ui_executions"));

const pid = (req: any) => String(req.query.projectId || req.body?.projectId || "");

// 别名：前端 service 的 uiCaseStepDetails 指向 /testcases-case-steps，与 /case-step-details 同源同表
router.use("/testcases-case-steps", crudRouter("ui_case_step_details"));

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
