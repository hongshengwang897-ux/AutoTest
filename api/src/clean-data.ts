/**
 * 数据清理脚本 — 仅保留种子数据，删除其余业务数据
 *
 * 保留：
 *   - projects：默认项目（名称 "默认项目"）
 *   - environments：[演示] 提取示例环境
 *   - api_cases：[演示] 响应提取示例
 *   - settings：全局配置（含 profile / 超时 / 通知等）
 *   - modules：目录树（1 行，属结构配置）
 *   - users：系统用户（1 行）
 *   - alerts：告警规则（1 行）
 *   - ai_llm_configs / ai_prompts：AI 配置（用户可自行配置，保留）
 * 删除：其余全部业务数据（接口用例/定义、UI 元素与用例、执行记录、报告、任务等）
 *
 * 用法：
 *   cd api && node dist/clean-data.js          # 使用 dist 编译产物
 *   cd api && npx tsx src/clean-data.ts        # 直接运行源码
 *   加 --dry-run 参数可只统计不删除
 */
import { DatabaseSync } from "node:sqlite";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DB_PATH = join(__dirname, "..", "data", "app.db");
const DRY_RUN = process.argv.includes("--dry-run");

const KEEP_ENV_NAMES = ["[演示] 提取示例环境"];
const KEEP_CASE_NAMES = ["[演示] 响应提取示例"];

const db = new DatabaseSync(DB_PATH);

/** 需要清空的表（保留项所在的表在此单独处理） */
const CLEAR_TABLES = [
  "api_case_groups", "api_collection_runs", "api_db_configs", "api_env_variables",
  "api_executions", "api_functions", "api_global_headers", "api_interface_case_steps",
  "api_interface_cases", "api_interfaces", "api_modules", "api_report_details", "api_reports",
  "api_sync_configs", "api_sync_history", "api_tags", "api_task_case_results",
  "api_task_executions", "api_task_suite_cases", "api_task_suites", "api_testcase_steps",
  "api_testcases", "campaigns", "cases", "elements", "executions", "performance_runs",
  "performance_scenarios", "reports", "schedules",
  "ui_actuators", "ui_auth_states", "ui_batch_executions", "ui_case_step_details",
  "ui_elements", "ui_env_configs", "ui_executions", "ui_modules", "ui_page_step_details",
  "ui_page_steps", "ui_pages", "ui_public_data", "ui_testcases",
  "ai_chat_messages", "ai_chat_sessions",
];

/** 保留指定行的表：表名 → 保留条件 */
const FILTERED_TABLES: { table: string; column: string; values: string[] }[] = [
  { table: "environments", column: "name", values: KEEP_ENV_NAMES },
  { table: "api_cases", column: "name", values: KEEP_CASE_NAMES },
];

function tableExists(table: string): boolean {
  const row = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table);
  return Boolean(row);
}

function countOf(table: string): number {
  if (!tableExists(table)) return 0;
  try { return db.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get() as unknown as { n: number } ? (db.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get() as { n: number }).n : 0; }
  catch { return 0; }
}

function deleteWhereNotIn(table: string, column: string, values: string[]): number {
  if (!tableExists(table)) return 0;
  const placeholders = values.map(() => "?").join(",");
  const before = countOf(table);
  const info = db.prepare(`DELETE FROM "${table}" WHERE "${column}" NOT IN (${placeholders})`).run(...values);
  return before - Number(info.changes);
}

const summary: Record<string, number> = {};

// 1. 清空整表
for (const table of CLEAR_TABLES) {
  if (!tableExists(table)) continue;
  const before = countOf(table);
  if (before === 0) continue;
  if (!DRY_RUN) db.exec(`DELETE FROM "${table}"`);
  summary[table] = before;
}

// 2. 过滤保留（仅保留种子行）
for (const { table, column, values } of FILTERED_TABLES) {
  const removed = deleteWhereNotIn(table, column, values);
  if (removed > 0) summary[`${table}(保留${values.length}条)`] = removed;
}

// 3. 清理迁移批次标记（迁移已回滚，不再需要）
if (tableExists("settings")) {
  db.prepare("DELETE FROM settings WHERE key = ?").run("wharttest.migrate.batch");
}

if (!DRY_RUN) {
  db.exec("VACUUM");
}
db.close();

const total = Object.values(summary).reduce((sum, n) => sum + n, 0);
console.log(DRY_RUN ? "[dry-run] 将清理：" : "已清理：");
for (const [table, count] of Object.entries(summary)) console.log(`  ${table}: ${count} 行`);
console.log(`合计删除 ${total} 行`);
console.log("保留：默认项目、[演示] 提取示例环境、[演示] 响应提取示例、settings 全局配置");
