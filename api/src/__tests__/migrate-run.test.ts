import { describe, it, expect, beforeEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWharttestTables } from "../data/wharttest-tables.js";
import { runMigration, rollbackMigration, migrateAuthStateFiles } from "../migrate-wharttest.js";

function buildLegacy(db: DatabaseSync): void {
  db.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
  db.exec(`CREATE TABLE api_cases (
    id TEXT PRIMARY KEY, name TEXT DEFAULT '', description TEXT DEFAULT '', method TEXT DEFAULT 'GET',
    url TEXT DEFAULT '', headers TEXT DEFAULT '[]', query_params TEXT DEFAULT '[]', body_type TEXT DEFAULT 'none',
    body TEXT DEFAULT '', assertions TEXT DEFAULT '[]', variables TEXT DEFAULT '{}', extractions TEXT DEFAULT '[]',
    environment_id TEXT DEFAULT '', group_name TEXT DEFAULT '', sort_order INTEGER DEFAULT 0,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
  db.exec(`CREATE TABLE api_executions (
    id TEXT PRIMARY KEY, case_id TEXT DEFAULT '', case_name TEXT DEFAULT '', status TEXT DEFAULT 'success',
    method TEXT DEFAULT 'GET', url TEXT DEFAULT '', status_code INTEGER DEFAULT 0, duration INTEGER DEFAULT 0,
    response_size INTEGER DEFAULT 0, request_headers TEXT DEFAULT '{}', request_body TEXT DEFAULT '',
    response_headers TEXT DEFAULT '{}', response_body TEXT DEFAULT '', assertion_results TEXT DEFAULT '[]',
    error_message TEXT DEFAULT '', created_at TEXT NOT NULL, ended_at TEXT DEFAULT '')`);
  db.exec(`CREATE TABLE cases (
    id TEXT PRIMARY KEY, name TEXT DEFAULT '', description TEXT DEFAULT '', script TEXT DEFAULT '',
    steps_json TEXT DEFAULT '[]', language TEXT DEFAULT 'typescript', tags TEXT DEFAULT '[]',
    group_name TEXT DEFAULT '', environment_id TEXT DEFAULT '', precondition_case_id TEXT DEFAULT '',
    precondition_case_ids TEXT DEFAULT '[]', status TEXT DEFAULT 'draft', version INTEGER DEFAULT 1,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
  db.exec(`CREATE TABLE elements (
    id TEXT PRIMARY KEY, name TEXT DEFAULT '', type TEXT DEFAULT '', selector TEXT DEFAULT '',
    selector_type TEXT DEFAULT 'css', page TEXT DEFAULT '', description TEXT DEFAULT '', tags TEXT DEFAULT '[]',
    source TEXT DEFAULT 'manual', usage_count INTEGER DEFAULT 0, last_used TEXT DEFAULT '',
    created_at TEXT NOT NULL)`);
  db.exec(`CREATE TABLE environments (
    id TEXT PRIMARY KEY, name TEXT DEFAULT '', url TEXT DEFAULT '', type TEXT DEFAULT 'dev',
    scope TEXT DEFAULT 'platform', variables TEXT DEFAULT '{}', accounts TEXT DEFAULT '[]',
    status TEXT DEFAULT 'online', parent_id TEXT DEFAULT '', is_default INTEGER DEFAULT 0)`);
}

function seedLegacy(db: DatabaseSync): void {
  const ts = new Date().toISOString();
  const assertions = JSON.stringify([
    { source: "status", operator: "equals", target: "", expected: "200" },
    { source: "json", operator: "equals", target: "data.id", expected: "1" },
  ]);
  const extractions = JSON.stringify([{ variable: "token", path: "data.token", scope: "case" }]);
  const insertCase = db.prepare(
    `INSERT INTO api_cases (id,name,description,method,url,headers,query_params,body_type,body,assertions,variables,extractions,environment_id,group_name,sort_order,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  );
  insertCase.run("ac1", "登录", "旧用例1", "POST", "/login", "[]", "[]", "json", "{}", assertions, "{}", extractions, "e1", "g", 0, ts, ts);
  insertCase.run("ac2", "列表", "", "GET", "/list", "[]", "[]", "none", "", "[]", "{}", "[]", "", "", 1, ts, ts);

  db.prepare(
    `INSERT INTO api_executions (id,case_id,case_name,status,method,url,status_code,duration,response_size,request_headers,request_body,response_headers,response_body,assertion_results,error_message,created_at,ended_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).run("ae1", "ac1", "登录", "success", "POST", "/login", 200, 120, 88, "{}", "{}", "{}", "{}", "[]", "", ts, ts);

  const steps = JSON.stringify([
    { action: "click", selector: "#login", value: "", description: "点登录" },
    { action: "fill", selector: "#user", value: "tom", description: "填用户" },
    { action: "assert", selector: ".title", value: "首页", description: "断言" },
    { action: "wait", selector: "", value: "800", description: "等待" },
  ]);
  db.prepare(
    `INSERT INTO cases (id,name,description,script,steps_json,language,tags,group_name,environment_id,precondition_case_id,precondition_case_ids,status,version,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).run("c1", "UI登录", "", "", steps, "typescript", "[]", "", "", "", "[]", "draft", 1, ts, ts);

  const insertEl = db.prepare(
    `INSERT INTO elements (id,name,type,selector,selector_type,page,description,tags,source,usage_count,last_used,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
  );
  insertEl.run("el1", "按钮", "", "#btn", "css", "", "", "[]", "manual", 0, "", ts);
  insertEl.run("el2", "输入", "", "//input", "xpath", "", "", "[]", "manual", 0, "", ts);

  db.prepare(
    `INSERT INTO environments (id,name,url,type,scope,variables,accounts,status,parent_id,is_default)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
  ).run("e1", "测试环境", "http://x", "dev", "platform", JSON.stringify({ A: "1", B: "2" }), "[]", "online", "", 0);
}

function makeDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  createWharttestTables(db);
  buildLegacy(db);
  seedLegacy(db);
  return db;
}

const count = (db: DatabaseSync, table: string) =>
  (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

describe("runMigration", () => {
  let db: DatabaseSync;
  beforeEach(() => { db = makeDb(); });

  it("migrates all legacy tables with correct counts and backfill", () => {
    const r = runMigration(db);
    expect(r.batchId).toMatch(/^mig_/);
    expect(r.counts.apiInterfaces).toBe(2);
    expect(r.counts.apiTestcases).toBe(2);
    expect(r.counts.apiTestcaseSteps).toBe(2);
    expect(r.counts.apiReports).toBe(1);
    expect(r.counts.apiReportDetails).toBe(1);
    expect(r.counts.uiTestcases).toBe(1);
    expect(r.counts.uiPageSteps).toBe(1);
    expect(r.counts.uiCaseStepDetails).toBe(4);
    expect(r.counts.uiElements).toBe(2);
    expect(r.counts.apiEnvVariables).toBe(2);

    const iface = db.prepare("SELECT * FROM api_interfaces WHERE source_table='api_cases' ORDER BY source_id").get() as any;
    expect(iface.source_table).toBe("api_cases");
    expect(iface.source_id).toBe("ac1");

    const step = db.prepare("SELECT * FROM api_testcase_steps WHERE source_table='api_cases' LIMIT 1").get() as any;
    const data = JSON.parse(step.interface_data);
    expect(data.validators).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ eq: ["status_code", "200"] }),
        expect.objectContaining({ eq: ["data.id", "1"] }),
      ]),
    );

    const batch = db.prepare("SELECT value FROM settings WHERE key='wharttest.migrate.batch'").get() as any;
    expect(batch.value).toBe(r.batchId);
  });

  it("is idempotent — running twice does not duplicate rows", () => {
    runMigration(db);
    runMigration(db);
    expect(count(db, "api_interfaces")).toBe(2);
    expect(count(db, "ui_elements")).toBe(2);
    expect(count(db, "api_env_variables")).toBe(2);
    expect(count(db, "ui_case_step_details")).toBe(4);
  });

  it("rollback removes migrated rows and clears batch setting", () => {
    const r = runMigration(db);
    rollbackMigration(db, r.batchId);
    expect(count(db, "api_interfaces")).toBe(0);
    expect(count(db, "api_testcases")).toBe(0);
    expect(count(db, "api_testcase_steps")).toBe(0);
    expect(count(db, "api_reports")).toBe(0);
    expect(count(db, "api_report_details")).toBe(0);
    expect(count(db, "ui_testcases")).toBe(0);
    expect(count(db, "ui_page_steps")).toBe(0);
    expect(count(db, "ui_case_step_details")).toBe(0);
    expect(count(db, "ui_elements")).toBe(0);
    expect(count(db, "api_env_variables")).toBe(0);
    const batch = db.prepare("SELECT value FROM settings WHERE key='wharttest.migrate.batch'").get();
    expect(batch).toBeUndefined();
    // 旧表不受影响
    expect(count(db, "api_cases")).toBe(2);
    expect(count(db, "api_executions")).toBe(1);
    expect(count(db, "cases")).toBe(1);
    expect(count(db, "elements")).toBe(2);
    expect(count(db, "environments")).toBe(1);
  });
});

describe("migrateAuthStateFiles", () => {
  it("imports *.json files into ui_auth_states, idempotent on re-run", () => {
    const db = makeDb();
    const dir = mkdtempSync(join(tmpdir(), "mig-auth-"));
    const payload = JSON.stringify({ cookies: [], origins: [] });
    writeFileSync(join(dir, "host.json"), payload, "utf8");

    migrateAuthStateFiles(db, dir);
    const row = db.prepare("SELECT * FROM ui_auth_states WHERE source_table='auth-state-file'").get() as any;
    expect(row).toBeTruthy();
    expect(row.name).toBe("host");
    expect(row.state_json).toBe(payload);
    expect(row.source_table).toBe("auth-state-file");
    expect(row.source_id).toBe("host");

    const before = count(db, "ui_auth_states");
    migrateAuthStateFiles(db, dir);
    expect(count(db, "ui_auth_states")).toBe(before);

    rollbackMigration(db, "x");
    db.close();
  });
});
