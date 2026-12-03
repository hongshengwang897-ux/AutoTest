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
      saveNextRunAt(String(task.id), "");
      return;
    }
    const timer = setTimeout(() => {
      void executeScheduledTask(String(task.id), "scheduled");
      onceTimers.delete(String(task.id));
      // 一次性任务执行后自动禁用
      getDb().prepare("UPDATE scheduled_tasks SET status='disabled', next_run_at='' WHERE id=?").run(String(task.id));
    }, delay);
    onceTimers.set(String(task.id), timer);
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
  db.prepare(
    `INSERT INTO task_executions (id, project_id, created_at, updated_at, task_id, execution_id, trigger_type, status, test_status, started_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`
  ).run(id, String(task.project_id || ""), now(), now(), String(task.id), executionId, triggerType, "running", "pending", now());
  return { id, executionId };
}

/** 真实执行：按 module 分派，写执行记录 */
export async function executeScheduledTask(taskId: string, triggerType: string): Promise<{ status: string; executionId?: string }> {
  const db = getDb();
  const task = db.prepare("SELECT * FROM scheduled_tasks WHERE id=?").get(taskId) as Row | undefined;
  if (!task) return { status: "error" };

  const execution = createExecution(db, task, triggerType);
  db.prepare("UPDATE scheduled_tasks SET last_run_at=? WHERE id=?").run(now(), taskId);
  const logLines: string[] = [];
  const stamp = () => `[${now()}]`;
  logLines.push(`${stamp()} 开始执行任务: ${task.name}`);
  logLines.push(`${stamp()} 模块: ${task.module === "ui_automation" ? "UI 自动化" : "接口任务套件"}`);

  try {
    let pendingResult = false;
    if (String(task.module) === "ui_automation") {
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
      db.prepare("UPDATE task_executions SET batch_id=? WHERE id=?").run(String(body.batchId || ""), execution.id);
      logLines.push(`${stamp()} 批量执行已触发: batch_id=${body.batchId}`);
      pendingResult = true;
    } else {
      const suiteId = String(task.test_suite_id || "");
      if (!suiteId) throw new Error("未关联测试套件");
      logLines.push(`${stamp()} 套件: ${suiteId}，触发执行...`);
      const { fetch } = await import("undici");
      const port = process.env.PORT || "3001";
      const resp = await fetch(`http://127.0.0.1:${port}/api/autotest/api/task-suites/${suiteId}/run`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: task.project_id, environmentId: "" }),
      });
      const body = await resp.json() as any;
      if (!resp.ok) throw new Error(body?.error || "触发套件执行失败");
      db.prepare("UPDATE task_executions SET suite_execution_id=?, report_id=?, test_status=? WHERE id=?")
        .run(String(body.executionId || ""), String(body.reportId || ""), body.status === "failed" ? "failed" : "success", execution.id);
      logLines.push(`${stamp()} 套件执行完成: status=${body.status}`);
      pendingResult = false;
    }

    const finalStatus = pendingResult ? "running" : "success";
    const testStatus = pendingResult ? "pending" : "success";
    db.prepare("UPDATE task_executions SET status=?, test_status=?, log=?, finished_at=? WHERE id=?")
      .run(finalStatus, testStatus, logLines.join("\n"), pendingResult ? "" : now(), execution.id);
    return { status: "success", executionId: execution.executionId };
  } catch (err: any) {
    const message = err?.message || String(err);
    logLines.push(`${stamp()} 执行失败: ${message}`);
    db.prepare("UPDATE task_executions SET status='failed', test_status='failed', log=?, error_message=?, finished_at=? WHERE id=?")
      .run(logLines.join("\n"), message, now(), execution.id);
    // 失败重试
    if (task.retry_enabled) {
      const retries = Number(task.retry_count) || 3;
      const interval = Number(task.retry_interval) || 2;
      const attempt = Number(db.prepare("SELECT COUNT(*) AS n FROM task_executions WHERE task_id=? AND trigger_type=? AND status='failed'").get(taskId, triggerType)?.n || 0);
      if (attempt < retries) {
        const delay = interval * 60 * 1000;
        const timer = setTimeout(() => { void executeScheduledTask(taskId, triggerType); }, delay);
        timer.unref?.();
        logLines.push(`${stamp()} 将在 ${interval} 分钟后重试（第 ${attempt + 1}/${retries} 次）`);
      }
    }
    return { status: "failed", executionId: execution.executionId };
  }
}
