/**
 * 任务中心 — 定时任务配置 + 执行记录
 *
 * 契约参照通用测试平台任务中心：
 * - ScheduledTask：名称/描述/所属模块(UI自动化|接口任务套件)/调度策略(once|hourly|daily|weekly)
 *   /重试策略/失败自愈/状态(disabled|running)
 * - TaskExecution：执行ID/触发方式(scheduled|manual|api)/状态/测试结果/起止时间/日志
 *
 * 调度注册委托 task-center-scheduler.ts（node-cron 实现）；真实执行分派到
 * 既有 UI 批量执行与接口任务套件执行，不重写执行引擎。
 */
import { Router } from "express";
import type { DatabaseSync } from "node:sqlite";
import { getDb } from "../data/db.js";
import { createId, now } from "../data/db-util.js";
import {
  registerScheduledTask,
  unregisterScheduledTask,
  computeNextRunAt,
} from "../task-center-scheduler.js";

type Row = Record<string, any>;

function parseJson<T>(raw: any, fallback: T): T {
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw !== "string") return raw as T;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

/** 生成可读执行ID：run_<时间戳>_<短随机> */
function newExecutionId(): string {
  const ts = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  return `run_${ts}_${createId().slice(-6)}`;
}

/** ScheduledTask 行 → API 契约（camelCase + scheduleDisplay） */
function taskApi(row: Row) {
  const scheduleType = String(row.schedule_type || "daily");
  const weeklyDays = parseJson<number[]>(row.weekly_days, []);
  const dayNames = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
  let scheduleDisplay = scheduleType;
  if (scheduleType === "once") {
    scheduleDisplay = row.once_datetime ? `一次性 ${String(row.once_datetime).replace("T", " ").slice(0, 16)}` : "一次性（未设置时间）";
  } else if (scheduleType === "daily") {
    scheduleDisplay = row.daily_time ? `每天 ${row.daily_time}` : "每天";
  } else if (scheduleType === "hourly") {
    scheduleDisplay = `每小时第 ${Number(row.hourly_minute) || 0} 分钟`;
  } else if (scheduleType === "weekly") {
    const days = weeklyDays.filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b).map((d) => dayNames[d]).join("、");
    scheduleDisplay = `每周 ${days} ${row.weekly_time || ""}`.trim();
  }
  return {
    id: String(row.id), projectId: String(row.project_id || ""),
    name: String(row.name || ""), description: String(row.description || ""),
    module: String(row.module || "ui_automation"),
    executionTarget: String(row.execution_target || "actuator"),
    testSuiteId: String(row.test_suite_id || ""),
    uiTestcaseIds: parseJson<string[]>(row.ui_testcase_ids, []),
    actuatorId: String(row.actuator_id || ""),
    // FIX-A3：执行环境透出（scheduled_tasks.environment_id）
    environmentId: String(row.environment_id || ""),
    scheduleType, onceDatetime: String(row.once_datetime || ""),
    dailyTime: String(row.daily_time || ""), weeklyDays,
    weeklyTime: String(row.weekly_time || ""), hourlyMinute: Number(row.hourly_minute) || 0,
    retryEnabled: !!row.retry_enabled, retryCount: Number(row.retry_count) || 3,
    retryInterval: Number(row.retry_interval) || 2,
    autoHealEnabled: !!row.auto_heal_enabled, healCaseLimit: Number(row.heal_case_limit) || 5,
    status: String(row.status || "disabled"),
    lastRunAt: String(row.last_run_at || ""), nextRunAt: String(row.next_run_at || ""),
    scheduleDisplay, createdAt: String(row.created_at || ""), updatedAt: String(row.updated_at || ""),
  };
}

/** TaskExecution 行 → API 契约 */
function executionApi(row: Row) {
  return {
    id: String(row.id), taskId: String(row.task_id || ""),
    executionId: String(row.execution_id || ""),
    triggerType: String(row.trigger_type || "scheduled"),
    status: String(row.status || "running"),
    testStatus: String(row.test_status || "pending"),
    batchId: String(row.batch_id || ""), suiteExecutionId: String(row.suite_execution_id || ""),
    reportId: String(row.report_id || ""),
    startedAt: String(row.started_at || ""), finishedAt: String(row.finished_at || ""),
    duration: String(row.duration || "—"), log: String(row.log || ""),
    errorMessage: String(row.error_message || ""),
  };
}

function getTask(db: DatabaseSync, projectId: string, id: string): Row | undefined {
  return db.prepare("SELECT * FROM scheduled_tasks WHERE id=? AND project_id=?").get(id, projectId) as Row | undefined;
}

/** 详情及变更类路由必须显式带项目上下文，避免跨项目或全局访问。 */
function requireProjectId(req: any, res: any): string | null {
  const projectId = String(req.query.projectId || req.body?.projectId || "");
  if (!projectId) {
    res.status(400).json({ error: "projectId 必填" });
    return null;
  }
  return projectId;
}

/** 校验调度字段，返回错误信息或 null（FIX-A11：PUT 部分更新时须传入「合并后的完整对象」） */
export function validateSchedule(body: Row): string | null {
  if (!String(body.projectId || body.project_id || "")) return "projectId 必填";
  const type = String(body.scheduleType || body.schedule_type || "daily");
  if (type === "once" && !String(body.onceDatetime || body.once_datetime || "")) return "仅执行一次时必须指定执行时间";
  if (type === "daily") {
    const dailyTime = String(body.dailyTime || body.daily_time || "");
    if (!dailyTime) return "每天执行时必须指定时间";
    // FIX-A11：daily_time 必须是合法的 HH:mm
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(dailyTime)) return "每天执行时间格式必须为 HH:mm（如 08:30）";
  }
  if (type === "hourly") {
    const raw = body.hourlyMinute !== undefined ? body.hourlyMinute : body.hourly_minute;
    if (raw === undefined) return "每小时执行时必须指定分钟数";
    // FIX-A11：hourly_minute 必须是 0-59 的整数
    const minute = Number(raw);
    if (!Number.isInteger(minute) || minute < 0 || minute > 59) return "每小时执行分钟数必须为 0-59 的整数";
  }
  if (type === "weekly") {
    const days = body.weeklyDays !== undefined ? body.weeklyDays : body.weekly_days;
    if (days === undefined || days === null || (typeof days === "string" && !days)) return "每周执行时必须选择至少一天";
    // FIX-A11：weekly_days 必须是数组且每项为 0-6 的整数（兼容旧库 JSON 字符串形态）
    const parsed = typeof days === "string" ? parseJson<number[]>(days, []) : days;
    if (!Array.isArray(parsed) || parsed.length === 0) return "每周执行时必须选择至少一天";
    if (!parsed.every((d) => Number.isInteger(Number(d)) && Number(d) >= 0 && Number(d) <= 6)) return "每周执行日必须为 0-6 的整数";
    if (!String(body.weeklyTime || body.weekly_time || "")) return "每周执行时必须指定时间";
  }
  return null;
}

/** 创建任务记录（INSERT），返回创建后的行 */
function insertTask(db: DatabaseSync, projectId: string, body: Row): Row {
  const ts = now();
  const id = createId();
  db.prepare(
    `INSERT INTO scheduled_tasks (id, project_id, created_at, updated_at, name, description, module, execution_target,
      test_suite_id, ui_testcase_ids, actuator_id, environment_id, schedule_type, once_datetime, daily_time, weekly_days, weekly_time,
      hourly_minute, retry_enabled, retry_count, retry_interval, auto_heal_enabled, heal_case_limit, status)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  ).run(
    id, projectId, ts, ts,
    String(body.name || "未命名任务"), String(body.description || ""),
    String(body.module || "ui_automation"), String(body.executionTarget || "actuator"),
    String(body.testSuiteId || ""), JSON.stringify(body.uiTestcaseIds || []),
    String(body.actuatorId || ""),
    String(body.environmentId || ""), // FIX-A3：执行环境（字段 environmentId ↔ 列 environment_id）
    String(body.scheduleType || "daily"),
    String(body.onceDatetime || ""), String(body.dailyTime || ""),
    JSON.stringify(body.weeklyDays || []), String(body.weeklyTime || ""),
    Number(body.hourlyMinute) || 0,
    body.retryEnabled ? 1 : 0, Number(body.retryCount) || 3, Number(body.retryInterval) || 2,
    body.autoHealEnabled ? 1 : 0, Number(body.healCaseLimit) || 5,
    // 新建任务默认停用，由用户手动启用（创建即 running 会导致调度器立即生效且无法再 enable）
    "disabled",
  );
  return getTask(db, projectId, id)!;
}

/** 更新任务记录（UPDATE，未提供的字段沿用旧值） */
function updateTaskRow(db: DatabaseSync, projectId: string, id: string, body: Row, existing: Row): Row {
  db.prepare(
    `UPDATE scheduled_tasks SET updated_at=?, name=?, description=?, module=?, execution_target=?,
      test_suite_id=?, ui_testcase_ids=?, actuator_id=?, environment_id=?, schedule_type=?, once_datetime=?, daily_time=?,
      weekly_days=?, weekly_time=?, hourly_minute=?, retry_enabled=?, retry_count=?, retry_interval=?,
      auto_heal_enabled=?, heal_case_limit=? WHERE id=? AND project_id=?`
  ).run(
    now(),
    String(body.name ?? existing.name), String(body.description ?? existing.description),
    String(body.module ?? existing.module), String(body.executionTarget ?? existing.execution_target),
    String(body.testSuiteId ?? existing.test_suite_id),
    JSON.stringify(body.uiTestcaseIds ?? parseJson(existing.ui_testcase_ids, [])),
    String(body.actuatorId ?? existing.actuator_id),
    String((body.environmentId ?? existing.environment_id) || ""), // FIX-A3：执行环境沿用旧值兜底
    String(body.scheduleType ?? existing.schedule_type),
    String(body.onceDatetime ?? existing.once_datetime), String(body.dailyTime ?? existing.daily_time),
    JSON.stringify(body.weeklyDays ?? parseJson(existing.weekly_days, [])),
    String(body.weeklyTime ?? existing.weekly_time),
    body.hourlyMinute !== undefined ? Number(body.hourlyMinute) : Number(existing.hourly_minute) || 0,
    (body.retryEnabled ?? existing.retry_enabled) ? 1 : 0,
    Number(body.retryCount ?? existing.retry_count) || 3,
    Number(body.retryInterval ?? existing.retry_interval) || 2,
    (body.autoHealEnabled ?? existing.auto_heal_enabled) ? 1 : 0,
    Number(body.healCaseLimit ?? existing.heal_case_limit) || 5,
    id, projectId,
  );
  return getTask(db, projectId, id)!;
}

/** 定时任务 CRUD 子路由 */
function taskCrudRoutes(db: () => DatabaseSync, pid: (req: any) => string): Router {
  const router = Router();
  router.get("/scheduled-tasks", (req, res) => {
    const projectId = pid(req);
    const status = String(req.query.status || "");
    const module = String(req.query.module || "");
    const search = String(req.query.search || "");
    let rows = db().prepare("SELECT * FROM scheduled_tasks WHERE project_id=? ORDER BY created_at DESC").all(projectId) as Row[];
    if (status) rows = rows.filter((r) => r.status === status);
    if (module) rows = rows.filter((r) => r.module === module);
    if (search) rows = rows.filter((r) => String(r.name).includes(search));
    res.json({ items: rows.map(taskApi), total: rows.length });
  });
  router.get("/scheduled-tasks/:id", (req, res) => {
    const projectId = requireProjectId(req, res);
    if (!projectId) return;
    const row = getTask(db(), projectId, req.params.id);
    if (!row) { res.status(404).json({ error: "not found" }); return; }
    res.json(taskApi(row));
  });
  router.post("/scheduled-tasks", (req, res) => {
    const projectId = pid(req);
    const body = req.body || {};
    const err = validateSchedule({ ...body, projectId }); // FIX-A11：projectId 非空校验
    if (err) { res.status(400).json({ error: err }); return; }
    const row = insertTask(db(), projectId, body);
    registerScheduledTask(row);
    res.status(201).json(taskApi(getTask(db(), projectId, row.id)!));
  });
  router.put("/scheduled-tasks/:id", (req, res) => {
    const projectId = requireProjectId(req, res);
    if (!projectId) return;
    const body = req.body || {};
    const existing = getTask(db(), projectId, req.params.id);
    if (!existing) { res.status(404).json({ error: "not found" }); return; }
    // FIX-A11：部分更新时基于「合并后的完整对象」校验（现有契约 camelCase 优先，body 覆盖），避免只传部分字段漏校验/误判
    const merged: Row = { ...taskApi(existing), ...body, projectId };
    const err = validateSchedule(merged);
    if (err) { res.status(400).json({ error: err }); return; }
    const row = updateTaskRow(db(), projectId, req.params.id, body, existing);
    if (row.status === "running") registerScheduledTask(row);
    else unregisterScheduledTask(String(row.id));
    res.json(taskApi(getTask(db(), projectId, req.params.id)!));
  });
  router.delete("/scheduled-tasks/:id", (req, res) => {
    const projectId = requireProjectId(req, res);
    if (!projectId) return;
    const existing = getTask(db(), projectId, req.params.id);
    if (!existing) { res.status(404).json({ error: "not found" }); return; }
    unregisterScheduledTask(String(existing.id));
    // FIX-A9：删除任务时在事务中连带删除其执行记录，避免孤儿 task_executions（写法与 db.ts 的 BEGIN/COMMIT/ROLLBACK 一致）
    const conn = db();
    conn.exec("BEGIN");
    try {
      conn.prepare("DELETE FROM task_executions WHERE task_id=?").run(String(existing.id));
      conn.prepare("DELETE FROM scheduled_tasks WHERE id=? AND project_id=?").run(req.params.id, projectId);
      conn.exec("COMMIT");
    } catch (error) {
      try { conn.exec("ROLLBACK"); } catch { /* 事务未激活 */ }
      throw error;
    }
    res.json({ ok: true });
  });
  return router;
}

/** 任务操作子路由：启用 / 关闭 / 立即执行 */
function taskActionRoutes(db: () => DatabaseSync, pid: (req: any) => string): Router {
  const router = Router();
  router.post("/scheduled-tasks/:id/enable", (req, res) => {
    const projectId = requireProjectId(req, res);
    if (!projectId) return;
    const existing = getTask(db(), projectId, req.params.id);
    if (!existing) { res.status(404).json({ error: "not found" }); return; }
    if (existing.status === "running") { res.status(400).json({ error: "只有未启用的任务可以开启" }); return; }
    const update = db().prepare("UPDATE scheduled_tasks SET status='running', updated_at=? WHERE id=? AND project_id=?");
    update.run(now(), req.params.id, projectId);
    const row = getTask(db(), projectId, req.params.id)!;
    registerScheduledTask(row);
    res.json(taskApi(getTask(db(), projectId, req.params.id)!));
  });
  router.post("/scheduled-tasks/:id/disable", (req, res) => {
    const projectId = requireProjectId(req, res);
    if (!projectId) return;
    const existing = getTask(db(), projectId, req.params.id);
    if (!existing) { res.status(404).json({ error: "not found" }); return; }
    if (existing.status !== "running") { res.status(400).json({ error: "只有运行中的任务可以关闭" }); return; }
    unregisterScheduledTask(String(existing.id));
    const update = db().prepare("UPDATE scheduled_tasks SET status='disabled', next_run_at='', updated_at=? WHERE id=? AND project_id=?");
    update.run(now(), req.params.id, projectId);
    res.json(taskApi(getTask(db(), projectId, req.params.id)!));
  });
  router.post("/scheduled-tasks/:id/run-now", (req, res) => {
    const projectId = requireProjectId(req, res);
    if (!projectId) return;
    const existing = getTask(db(), projectId, req.params.id);
    if (!existing) { res.status(404).json({ error: "not found" }); return; }
    // FIX-A10：并发保护——最近一条手动触发的执行记录若 30 分钟内仍在 running，拒绝重复执行
    const recent = db().prepare(
      "SELECT started_at FROM task_executions WHERE task_id=? AND trigger_type='manual' AND status='running' ORDER BY started_at DESC LIMIT 1"
    ).get(String(existing.id)) as Row | undefined;
    if (recent) {
      const startedMs = Date.parse(String(recent.started_at || ""));
      if (Number.isFinite(startedMs) && Date.now() - startedMs < 30 * 60 * 1000) {
        res.status(409).json({ error: "任务正在执行中，请稍后再试" });
        return;
      }
    }
    void import("../task-center-scheduler.js").then(({ executeScheduledTask }) => {
      void executeScheduledTask(String(existing.id), "manual");
      res.json({ message: "任务已提交执行" });
    });
  });
  return router;
}

/** 执行记录子路由 */
function executionRoutes(db: () => DatabaseSync, pid: (req: any) => string): Router {
  const router = Router();
  router.get("/scheduled-tasks/:id/executions", (req, res) => {
    const projectId = requireProjectId(req, res);
    if (!projectId) return;
    const task = getTask(db(), projectId, req.params.id);
    if (!task) { res.status(404).json({ error: "not found" }); return; }
    const rows = db().prepare("SELECT * FROM task_executions WHERE task_id=? AND project_id=? ORDER BY started_at DESC").all(req.params.id, projectId) as Row[];
    res.json({ items: rows.map(executionApi), total: rows.length });
  });
  router.get("/task-executions/:id/log", (req, res) => {
    const projectId = requireProjectId(req, res);
    if (!projectId) return;
    const row = db().prepare("SELECT * FROM task_executions WHERE id=? AND project_id=?").get(req.params.id, projectId) as Row | undefined;
    if (!row) { res.status(404).json({ error: "not found" }); return; }
    res.json({ executionId: row.execution_id, log: String(row.log || ""), errorMessage: String(row.error_message || ""), status: String(row.status || ""), duration: String(row.duration || "—") });
  });
  router.delete("/task-executions/:id", (req, res) => {
    const projectId = requireProjectId(req, res);
    if (!projectId) return;
    const result = db().prepare("DELETE FROM task_executions WHERE id=? AND project_id=?").run(req.params.id, projectId);
    if (!result.changes) { res.status(404).json({ error: "not found" }); return; }
    res.json({ ok: true });
  });
  router.get("/scheduled-tasks/:id/next-run", (req, res) => {
    const projectId = requireProjectId(req, res);
    if (!projectId) return;
    const row = getTask(db(), projectId, req.params.id);
    if (!row) { res.status(404).json({ error: "not found" }); return; }
    res.json({ nextRunAt: computeNextRunAt(String(row.id)) });
  });
  return router;
}

export function createTaskCenterRouter(): Router {
  const router = Router();
  const db = () => getDb();
  const pid = (req: any) => String(req.query.projectId || req.body?.projectId || "");
  router.use(taskCrudRoutes(db, pid));
  router.use(taskActionRoutes(db, pid));
  router.use(executionRoutes(db, pid));
  return router;
}

/** 供调度器回写执行记录的辅助（非路由） */
export function taskCenterExecutionApi(row: Row) { return executionApi(row); }
export function newTaskExecutionId() { return newExecutionId(); }
