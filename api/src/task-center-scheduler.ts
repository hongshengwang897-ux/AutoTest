/**
 * 任务中心调度器 — 把定时任务配置注册为真实的 cron 触发
 *
 * 参照通用测试平台任务中心的调度语义：
 * - schedule_type: once（仅一次，用 setTimeout）/ hourly / daily / weekly（node-cron）
 * - 失败重试：retry_enabled + retry_count + retry_interval(分钟)
 * - 真实执行：按 module 分派到 UI 批量执行或接口任务套件执行
 *
 * 与既有 scheduler.ts（旧 schedules 表）解耦，独立维护一张内存任务表。
 */
import cron, { type ScheduledTask as CronTask } from "node-cron";
import type { DatabaseSync } from "node:sqlite";
import { getDb, now } from "./data/db.js";
import { createId } from "./data/db-util.js";

type Row = Record<string, any>;

const cronTasks = new Map<string, CronTask>();
const onceTimers = new Map<string, NodeJS.Timeout>();

function parseJson<T>(raw: any, fallback: T): T {
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw !== "string") return raw as T;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

/** 日志时间戳前缀（提升到模块级，供批次轮询回写复用） */
const stamp = () => `[${now()}]`;

/** 把调度策略转成 cron 表达式（once 除外，once 用 setTimeout） */
export function scheduleToCron(task: Row): string | null {
  const type = String(task.schedule_type || "daily");
  if (type === "hourly") return `${Number(task.hourly_minute) || 0} * * * *`;
  if (type === "daily") {
    const [h = "8", m = "0"] = String(task.daily_time || "08:00").split(":");
    return `${Number(m)} ${Number(h)} * * *`;
  }
  if (type === "weekly") {
    const [h = "8", m = "0"] = String(task.weekly_time || "08:00").split(":");
    const days = parseJson<number[]>(task.weekly_days, []).filter((d) => d >= 0 && d <= 6);
    if (!days.length) return null;
    // 0=周一…6=周日 → cron 0/1=周日/周一，转换：cron_dow = (d+1)%7
    const dow = [...new Set(days.map((d) => (d + 1) % 7))].sort((a, b) => a - b).join(",");
    return `${Number(m)} ${Number(h)} * * ${dow}`;
  }
  return null;
}

/** 计算下次运行时间（ISO 字符串或空） */
export function computeNextRunAt(taskId: string): string {
  const db = getDb();
  const task = db.prepare("SELECT * FROM scheduled_tasks WHERE id=?").get(taskId) as Row | undefined;
  if (!task || task.status !== "running") return "";
  const type = String(task.schedule_type);
  if (type === "once") return task.once_datetime ? new Date(String(task.once_datetime)).toISOString() : "";
  if (onceTimers.has(taskId)) return task.next_run_at || "";
  const cronTask = cronTasks.get(taskId);
  if (!cronTask) return "";
  try {
    const ms = cronTask.msToNext();
    if (typeof ms === "number" && Number.isFinite(ms) && ms > 0) return new Date(Date.now() + ms).toISOString();
  } catch { /* msToNext 在部分 node-cron 版本不可用，走估算兜底 */ }
  // 兜底：按调度策略估算下次时间（node-cron msToNext 不可用时保证 UI 有值）
  const fallback = new Date();
  if (type === "hourly") fallback.setHours(fallback.getHours() + 1, Number(task.hourly_minute) || 0, 0, 0);
  else if (type === "weekly") fallback.setDate(fallback.getDate() + 7);
  else fallback.setDate(fallback.getDate() + 1);
  return fallback.toISOString();
}

function saveNextRunAt(taskId: string, nextRunAt: string) {
  getDb().prepare("UPDATE scheduled_tasks SET next_run_at=? WHERE id=?").run(nextRunAt, taskId);
}

/** 取消某任务的调度（cron + once timer） */
export function unregisterScheduledTask(taskId: string): void {
  const cronTask = cronTasks.get(taskId);
  if (cronTask) { cronTask.stop(); cronTask.destroy(); cronTasks.delete(taskId); }
  const timer = onceTimers.get(taskId);
  if (timer) { clearTimeout(timer); onceTimers.delete(taskId); }
}

/** 注册（或重新注册）一个定时任务 */
export function registerScheduledTask(task: Row): void {
  unregisterScheduledTask(String(task.id));
  if (task.status !== "running") { saveNextRunAt(String(task.id), ""); return; }

  const type = String(task.schedule_type);
  if (type === "once") {
    const target = String(task.once_datetime || "");
    if (!target) { saveNextRunAt(String(task.id), ""); return; }
    const delay = new Date(target).getTime() - Date.now();
    if (delay <= 0) {
      // 已过期：立即触发一次
      void executeScheduledTask(String(task.id), "scheduled");
      // FIX-A4：过期 once 任务补触发后同样禁用（与正常 timer 路径一致），避免服务重启后重复执行
      getDb().prepare("UPDATE scheduled_tasks SET status='disabled', next_run_at='' WHERE id=?").run(String(task.id));
      saveNextRunAt(String(task.id), "");
      return;
    }
    // FIX-A5：Node setTimeout 上限约 24.8 天（2147483647ms），超限会被强制截断成「立即执行」。
    // 选实现最小的「分段续期」方案：每段最多 2147483000ms，逐段递减到最后一段才真正执行任务。
    const MAX_TIMEOUT_MS = 2147483000;
    const onceTaskId = String(task.id);
    const armOnceTimer = (remaining: number) => {
      const timer = setTimeout(() => {
        if (remaining > MAX_TIMEOUT_MS) {
          // 中间分段：期间任务被注销/停用（onceTimers 里已不是本 timer）则放弃续期
          if (onceTimers.get(onceTaskId) === timer) armOnceTimer(remaining - MAX_TIMEOUT_MS);
          return;
        }
        onceTimers.delete(onceTaskId);
        void executeScheduledTask(onceTaskId, "scheduled");
        // 一次性任务执行后自动禁用
        getDb().prepare("UPDATE scheduled_tasks SET status='disabled', next_run_at='' WHERE id=?").run(onceTaskId);
      }, Math.min(remaining, MAX_TIMEOUT_MS));
      onceTimers.set(onceTaskId, timer);
    };
    armOnceTimer(delay);
    saveNextRunAt(String(task.id), new Date(target).toISOString());
    return;
  }

  const expression = scheduleToCron(task);
  if (!expression || !cron.validate(expression)) {
    console.warn(`[TaskCenter] 任务 ${task.name}(${task.id}) 的调度策略无效: ${expression}`);
    saveNextRunAt(String(task.id), "");
    return;
  }
  const cronTask = cron.schedule(expression, () => {
    const current = getDb().prepare("SELECT * FROM scheduled_tasks WHERE id=?").get(String(task.id)) as Row | undefined;
    if (!current || current.status !== "running") return;
    void executeScheduledTask(String(task.id), "scheduled");
    saveNextRunAt(String(task.id), computeNextRunAt(String(task.id)));
  });
  cronTasks.set(String(task.id), cronTask);
  saveNextRunAt(String(task.id), computeNextRunAt(String(task.id)));
}

/** 初始化：把所有运行中的任务重新注册（服务启动时调用） */
export function initializeTaskCenterScheduler(): void {
  for (const id of [...cronTasks.keys()]) unregisterScheduledTask(id);
  const rows = getDb().prepare("SELECT * FROM scheduled_tasks WHERE status='running'").all() as Row[];
  for (const row of rows) registerScheduledTask(row);
  console.log(`[TaskCenter] 已注册 ${cronTasks.size + onceTimers.size} 个定时任务`);
}

export function shutdownTaskCenterScheduler(): void {
  for (const id of [...cronTasks.keys()]) unregisterScheduledTask(id);
}

// ── 执行分派 ──

/** 创建一条执行记录 */
function createExecution(db: DatabaseSync, task: Row, triggerType: string) {
  const executionId = `run_${Date.now().toString().slice(0, 14)}_${createId().slice(-6)}`;
  const id = createId();
  const startedAt = now();
  db.prepare(
    `INSERT INTO task_executions (id, project_id, created_at, updated_at, task_id, execution_id, trigger_type, status, test_status, started_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`
  ).run(id, String(task.project_id || ""), now(), now(), String(task.id), executionId, triggerType, "running", "pending", startedAt);
  return { id, executionId, startedAt };
}

// ── FIX-A2：UI 批次结果轮询回写 ──
// 批次是异步执行的（调度器只拿到 batchId，没有完成回调），不轮询的话 task_executions 会永远停在
// running（僵尸记录）。这里用 setTimeout 链每 3s 查一次 ui_batch_executions 的状态
// （终态：2=全部通过 / 3=部分失败 / 4=全部失败），终态后回写执行记录；
// 轮询上限 30 分钟，超时按失败「批次超时未回写」处理。定时器 unref，不阻塞进程退出。
const BATCH_POLL_INTERVAL_MS = 3000;
const BATCH_POLL_TIMEOUT_MS = 30 * 60 * 1000;

function startBatchResultPoll(executionRowId: string, batchId: string, startedAt: string): void {
  if (!batchId) return;
  const deadline = Date.now() + BATCH_POLL_TIMEOUT_MS;
  const poll = () => {
    const timer = setTimeout(() => {
      try {
        const db = getDb();
        const batch = db.prepare("SELECT status FROM ui_batch_executions WHERE id=?").get(batchId) as Row | undefined;
        const statusNum = Number(batch?.status ?? 0);
        const finished = statusNum === 2 || statusNum === 3 || statusNum === 4;
        if (!finished && Date.now() < deadline) { poll(); return; }
        const timedOut = !finished;
        const finalStatus = !timedOut && statusNum === 2 ? "success" : "failed";
        const finishedAt = now();
        // FIX-A8：回写终态时补 duration = finished_at - started_at（毫秒）
        const durationMs = Math.max(0, Date.parse(finishedAt) - Date.parse(startedAt));
        const row = db.prepare("SELECT log FROM task_executions WHERE id=?").get(executionRowId) as Row | undefined;
        const extra = timedOut
          ? `${stamp()} 批次超时未回写（轮询超过 30 分钟）`
          : `${stamp()} 批次执行完成: batch_status=${statusNum}`;
        db.prepare("UPDATE task_executions SET status=?, test_status=?, finished_at=?, duration=?, log=?, error_message=? WHERE id=?")
          .run(
            finalStatus, finalStatus, finishedAt, String(durationMs),
            [String(row?.log || ""), extra].filter(Boolean).join("\n"),
            timedOut ? "批次超时未回写" : "",
            executionRowId,
          );
      } catch { /* 单次轮询异常忽略，下一轮重试 */ }
    }, BATCH_POLL_INTERVAL_MS);
    timer.unref?.();
  };
  poll();
}

// ── 性能场景执行结果轮询回写 ──
// 性能压测为异步排队执行（POST /scenarios/:id/run 返回 202 + runId，status=pending/running）。
// 这里用 setTimeout 链每 3s 查 performance_runs 的终态（success/failed/cancelled），
// 全部场景终态后回写执行记录；上限 60 分钟，超时按失败处理。定时器 unref，不阻塞进程退出。
const PERF_POLL_INTERVAL_MS = 3000;
const PERF_POLL_TIMEOUT_MS = 60 * 60 * 1000;

function startPerfResultPoll(executionRowId: string, runIds: string[], startedAt: string): void {
  if (!runIds.length) return;
  const deadline = Date.now() + PERF_POLL_TIMEOUT_MS;
  const placeholders = runIds.map(() => "?").join(",");
  const poll = () => {
    const timer = setTimeout(() => {
      try {
        const db = getDb();
        const rows = db.prepare(`SELECT id, status FROM performance_runs WHERE id IN (${placeholders})`).all(...runIds) as Row[];
        const terminal = (s: string) => s === "success" || s === "failed" || s === "cancelled";
        const allDone = rows.length === runIds.length && rows.every((r) => terminal(String(r.status)));
        if (!allDone && Date.now() < deadline) { poll(); return; }
        const timedOut = !allDone;
        const anyFailed = rows.some((r) => String(r.status) === "failed" || String(r.status) === "cancelled");
        const finalStatus = !timedOut && !anyFailed ? "success" : "failed";
        const finishedAt = now();
        const durationMs = Math.max(0, Date.parse(finishedAt) - Date.parse(startedAt));
        const row = db.prepare("SELECT log FROM task_executions WHERE id=?").get(executionRowId) as Row | undefined;
        const extra = timedOut
          ? `${stamp()} 性能场景超时未回写（轮询超过 60 分钟）`
          : `${stamp()} 性能场景全部完成: ${rows.map((r) => `${r.id}=${r.status}`).join(", ")}`;
        db.prepare("UPDATE task_executions SET status=?, test_status=?, finished_at=?, duration=?, log=?, error_message=? WHERE id=?")
          .run(
            finalStatus, finalStatus, finishedAt, String(durationMs),
            [String(row?.log || ""), extra].filter(Boolean).join("\n"),
            timedOut ? "性能场景超时未回写" : "",
            executionRowId,
          );
      } catch { /* 单次轮询异常忽略，下一轮重试 */ }
    }, PERF_POLL_INTERVAL_MS);
    timer.unref?.();
  };
  poll();
}

/** 真实执行：按 module 分派，写执行记录；retryIndex 为本次执行链内的重试序号（FIX-A6） */
export async function executeScheduledTask(taskId: string, triggerType: string, retryIndex = 0): Promise<{ status: string; executionId?: string }> {
  const db = getDb();
  const task = db.prepare("SELECT * FROM scheduled_tasks WHERE id=?").get(taskId) as Row | undefined;
  if (!task) return { status: "error" };

  const execution = createExecution(db, task, triggerType);
  db.prepare("UPDATE scheduled_tasks SET last_run_at=? WHERE id=?").run(now(), taskId);
  const logLines: string[] = [];
  const MODULE_LABELS: Record<string, string> = {
    ui_automation: "UI 自动化", test_suite: "接口任务套件", performance: "性能测试", app: "APP 自动化",
  };
  logLines.push(`${stamp()} 开始执行任务: ${task.name}`);
  logLines.push(`${stamp()} 模块: ${MODULE_LABELS[String(task.module)] || String(task.module)}`);

  try {
    let pendingResult = false;
    let suiteFailed = false;
    if (String(task.module) === "performance") {
      const scenarioIds = parseJson<string[]>(task.performance_scenario_ids, []);
      if (!scenarioIds.length) throw new Error("未关联任何性能场景");
      logLines.push(`${stamp()} 关联性能场景数: ${scenarioIds.length}，逐个触发压测...`);
      const { fetch } = await import("undici");
      const port = process.env.PORT || "3001";
      const runIds: string[] = [];
      for (const sid of scenarioIds) {
        const resp = await fetch(`http://127.0.0.1:${port}/api/performance-tests/scenarios/${sid}/run`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectId: task.project_id }),
        });
        const body = await resp.json() as any;
        if (!resp.ok) throw new Error(body?.error || `触发性能场景 ${sid} 失败`);
        runIds.push(String(body?.id || ""));
        logLines.push(`${stamp()} 性能场景 ${sid} 已排队: run_id=${body?.id || ""} status=${body?.status || ""}`);
      }
      const validRunIds = runIds.filter(Boolean);
      if (!validRunIds.length) throw new Error("性能场景未返回有效 run_id");
      db.prepare("UPDATE task_executions SET batch_id=? WHERE id=?").run(validRunIds.join(","), execution.id);
      startPerfResultPoll(execution.id, validRunIds, execution.startedAt);
      pendingResult = true;
    } else if (String(task.module) === "app") {
      const ids = parseJson<string[]>(task.app_testcase_ids, []);
      if (!ids.length) throw new Error("未关联任何 APP 自动化用例");
      const deviceId = String(task.app_device_id || "");
      if (!deviceId) throw new Error("未选择 APP 执行设备");
      logLines.push(`${stamp()} 关联 APP 用例数: ${ids.length}，设备: ${deviceId}，触发批量执行...`);
      const { fetch } = await import("undici");
      const port = process.env.PORT || "3001";
      const resp = await fetch(`http://127.0.0.1:${port}/api/autotest/app/batch-run`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: task.project_id, testcaseIds: ids, deviceId }),
      });
      const body = await resp.json() as any;
      if (!resp.ok) throw new Error(body?.error || "触发 APP 批量执行失败");
      const appFailed = Number(body.failed) > 0;
      db.prepare("UPDATE task_executions SET batch_id=?, test_status=? WHERE id=?")
        .run(String(body.batchId || ""), appFailed ? "failed" : "success", execution.id);
      logLines.push(`${stamp()} APP 批量执行完成: 通过=${body.passed} 失败=${body.failed} 跳过=${body.skipped}`);
      suiteFailed = appFailed;
      pendingResult = false;
    } else if (String(task.module) === "ui_automation") {
      const caseIds = parseJson<string[]>(task.ui_testcase_ids, []);
      if (!caseIds.length) throw new Error("未关联任何 UI 自动化用例");
      logLines.push(`${stamp()} 关联用例数: ${caseIds.length}，触发批量执行...`);
      // 复用既有 UI 批量执行（autotest-ui.ts /batch-run 逻辑）
      const { fetch } = await import("undici");
      const port = process.env.PORT || "3001";
      const resp = await fetch(`http://127.0.0.1:${port}/api/autotest/ui/batch-run`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: task.project_id, name: `定时任务-${task.name}`, caseIds }),
      });
      const body = await resp.json() as any;
      if (!resp.ok) throw new Error(body?.error || "触发批量执行失败");
      const batchId = String(body?.batchId || "");
      // FIX-A2：没有 batchId 就无法轮询回写，直接按失败处理，避免留下永久 running 的僵尸记录
      if (!batchId) throw new Error("触发批量执行未返回 batchId");
      db.prepare("UPDATE task_executions SET batch_id=? WHERE id=?").run(batchId, execution.id);
      logLines.push(`${stamp()} 批量执行已触发: batch_id=${batchId}`);
      // FIX-A2：批次异步执行、无完成回调，启动轮询在批次终态（成功/失败/超时）后回写执行记录，
      // 避免 task_executions 永远停留在 running
      startBatchResultPoll(execution.id, batchId, execution.startedAt);
      pendingResult = true;
    } else {
      const suiteId = String(task.test_suite_id || "");
      if (!suiteId) throw new Error("未关联测试套件");
      logLines.push(`${stamp()} 套件: ${suiteId}，触发执行...`);
      const { fetch } = await import("undici");
      const port = process.env.PORT || "3001";
      const resp = await fetch(`http://127.0.0.1:${port}/api/autotest/api/task-suites/${suiteId}/run`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        // FIX-A3：定时执行带上任务配置的执行环境（environment_id 列），不再恒为空
        body: JSON.stringify({ projectId: task.project_id, environmentId: String(task.environment_id || "") }),
      });
      const body = await resp.json() as any;
      if (!resp.ok) throw new Error(body?.error || "触发套件执行失败");
      // FIX-A1：以接口返回的 body.status 为准写 test_status，不再无条件按成功处理
      suiteFailed = String(body.status) === "failed";
      db.prepare("UPDATE task_executions SET suite_execution_id=?, report_id=?, test_status=? WHERE id=?")
        .run(String(body.executionId || ""), String(body.reportId || ""), suiteFailed ? "failed" : "success", execution.id);
      logLines.push(`${stamp()} 套件执行完成: status=${body.status}`);
      pendingResult = false;
    }

    const finalStatus = pendingResult ? "running" : suiteFailed ? "failed" : "success";
    const testStatus = pendingResult ? "pending" : suiteFailed ? "failed" : "success";
    const finishedAt = now();
    // FIX-A8：写终态时补 duration = finished_at - started_at（毫秒；started_at 为 ISO 字符串）
    const durationMs = Math.max(0, Date.parse(finishedAt) - Date.parse(execution.startedAt));
    db.prepare("UPDATE task_executions SET status=?, test_status=?, log=?, finished_at=?, duration=? WHERE id=?")
      .run(finalStatus, testStatus, logLines.join("\n"), pendingResult ? "" : finishedAt, pendingResult ? "" : String(durationMs), execution.id);
    return { status: "success", executionId: execution.executionId };
  } catch (err: any) {
    const message = err?.message || String(err);
    logLines.push(`${stamp()} 执行失败: ${message}`);
    // FIX-A6：重试判定改为「本次执行链内的重试序号 retryIndex」（历史失败数统计已删除，成功即天然停止）；
    // 手动 run-now（triggerType=manual）不自动重试
    const retries = Number(task.retry_count) || 3;
    const willRetry = !!task.retry_enabled && triggerType !== "manual" && retryIndex < retries;
    if (willRetry) {
      const interval = Number(task.retry_interval) || 2;
      // FIX-A7：重试日志先入 logLines 再写库，保证「将在 X 分钟后重试」落到执行日志里
      logLines.push(`${stamp()} 将在 ${interval} 分钟后重试（第 ${retryIndex + 1}/${retries} 次）`);
      const timer = setTimeout(() => { void executeScheduledTask(taskId, triggerType, retryIndex + 1); }, interval * 60 * 1000);
      timer.unref?.();
    }
    const finishedAt = now();
    // FIX-A8：失败终态同样补 duration（毫秒）
    const durationMs = Math.max(0, Date.parse(finishedAt) - Date.parse(execution.startedAt));
    db.prepare("UPDATE task_executions SET status='failed', test_status='failed', log=?, error_message=?, finished_at=?, duration=? WHERE id=?")
      .run(logLines.join("\n"), message, finishedAt, String(durationMs), execution.id);
    return { status: "failed", executionId: execution.executionId };
  }
}
