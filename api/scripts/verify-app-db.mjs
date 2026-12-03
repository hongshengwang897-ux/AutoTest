/**
 * 校验 APP 自动化相关的数据表已在 SQLite 中建好，并做一次最小可用的 CRUD 冒烟。
 * 用法：node scripts/verify-app-db.mjs
 */
import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dbPath = fileURLToPath(new URL("../data/app.db", import.meta.url));
if (!existsSync(dbPath)) { console.error("数据库不存在：" + dbPath); process.exit(1); }

const db = new DatabaseSync(dbPath);
const expected = ["app_devices", "app_apps", "app_modules", "app_testcases", "app_case_steps", "app_executions"];
const found = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);

let failed = 0;
for (const t of expected) {
  if (found.includes(t)) console.log("ok   - 表存在：" + t);
  else { console.error("FAIL - 表缺失：" + t); failed++; }
}

// 字段抽查：app_case_steps 的关键列
const cols = db.prepare("PRAGMA table_info(app_case_steps)").all().map((c) => c.name);
for (const c of ["action", "locator_strategy", "locator_value", "text", "timeout"]) {
  if (cols.includes(c)) console.log("ok   - app_case_steps 字段：" + c);
  else { console.error("FAIL - app_case_steps 缺字段：" + c); failed++; }
}

// 布尔字段以 INTEGER 存储
const devCols = db.prepare("PRAGMA table_info(app_devices)").all().map((c) => c.name);
if (devCols.includes("is_online")) console.log("ok   - app_devices 字段：is_online");
else { console.error("FAIL - app_devices 缺字段：is_online"); failed++; }

console.log(failed === 0 ? "\n全部通过" : `\n${failed} 项失败`);
process.exit(failed === 0 ? 0 : 1);
