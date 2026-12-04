/**
 * UI 执行器端到端集成测试 —— 真实 Playwright 浏览器执行结构化步骤
 *
 * 用 node:http 起本地页面，内存 SQLite 装配用例步骤，走完整执行链路：
 * 定位 → 操作 → 断言 → 变量 → 条件 → 自定义代码 → 失败重试 → 截图。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { DatabaseSync } from "node:sqlite";

// executor 通过传入的 db 实例访问数据（不经 getDb），直接用内存库即可
import { createAutotestTables } from "../data/autotest-tables.js";
import { executeUiCaseReal } from "../routes/autotest-ui-executor.js";

const PAGE_HTML = `<!DOCTYPE html><html><body>
  <input id="username" />
  <button id="btn" onclick="document.getElementById('out').textContent='clicked'">提交</button>
  <div id="out"></div>
  <span id="hidden-el" style="display:none">隐藏</span>
</body></html>`;

let server: http.Server;
let baseUrl = "";

beforeAll(async () => {
  server = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(PAGE_HTML);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

interface SeedOptions {
  caseId: string;
  envConfigId?: string;
  details: Array<Record<string, any>>;
  retry?: number;
}

/** 在内存库装配一条最小可执行用例（页面 + 元素 + 页面步骤 + 明细 + 用例步骤） */
function seedCase(db: DatabaseSync, opts: SeedOptions): void {
  const ts = new Date().toISOString();
  const row = (table: string, data: Record<string, any>) => {
    const cols = Object.keys(data);
    db.prepare(`INSERT INTO ${table} (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`)
      .run(...cols.map((c) => data[c]));
  };
  row("ui_pages", { id: "pg1", project_id: "p1", name: "测试页面", url: baseUrl, created_at: ts, updated_at: ts });
  row("ui_elements", { id: "el-user", project_id: "p1", page_id: "pg1", name: "用户名", locator_type: "css", locator_value: "#username", created_at: ts, updated_at: ts });
  row("ui_elements", { id: "el-btn", project_id: "p1", page_id: "pg1", name: "按钮", locator_type: "css", locator_value: "#btn", created_at: ts, updated_at: ts });
  row("ui_elements", { id: "el-out", project_id: "p1", page_id: "pg1", name: "输出", locator_type: "css", locator_value: "#out", created_at: ts, updated_at: ts });
  row("ui_elements", { id: "el-hidden", project_id: "p1", page_id: "pg1", name: "隐藏元素", locator_type: "css", locator_value: "#hidden-el", created_at: ts, updated_at: ts });
  row("ui_page_steps", { id: "ps1", project_id: "p1", page_id: "pg1", name: "主流程", created_at: ts, updated_at: ts });
  opts.details.forEach((d, i) => {
    row("ui_page_step_details", {
      id: `d${i + 1}`, project_id: "p1", page_step_id: "ps1",
      step_type: d.stepType, element_id: d.elementId || "", step_sort: i,
      ope_key: d.opeKey, ope_value: JSON.stringify(d.opeValue || {}),
      custom: d.custom || "", condition_value: d.conditionValue || "", func: d.func || "",
      description: d.description || "", created_at: ts, updated_at: ts,
    });
  });
  row("ui_testcases", { id: opts.caseId, project_id: "p1", module_id: "", name: "集成用例", description: "", level: "P2", status: "draft", env_config_id: opts.envConfigId || "", created_at: ts, updated_at: ts });
  row("ui_case_step_details", { id: "cs1", project_id: "p1", test_case_id: opts.caseId, page_step_id: "ps1", case_sort: 0, case_data: "{}", error_retry: opts.retry ?? 0, created_at: ts, updated_at: ts });
}

describe("executeUiCaseReal - 真实浏览器执行链路", () => {
  it("元素操作 + 断言 + 变量 + 条件 + 自定义代码 全链路通过", async () => {
    const db = new DatabaseSync(":memory:");
    createAutotestTables(db);
    seedCase(db, {
      caseId: "case-ok",
      envConfigId: "env1",
      details: [
        { stepType: 0, opeKey: "goto", opeValue: { value: "/" }, description: "打开页面" },
        { stepType: 0, opeKey: "fill", elementId: "el-user", opeValue: { value: "alice" }, description: "输入用户名" },
        { stepType: 0, opeKey: "click", elementId: "el-btn", opeValue: {}, description: "点提交" },
        { stepType: 1, opeKey: "assert_text", elementId: "el-out", opeValue: { expected: "clicked" }, description: "断言输出文本" },
        { stepType: 1, opeKey: "assert_visible", elementId: "el-user", opeValue: {}, description: "断言用户名可见" },
        { stepType: 3, opeKey: "setvar", opeValue: {}, custom: '{"token":"tk-1"}', description: "设置变量" },
        { stepType: 4, opeKey: "if", opeValue: {}, conditionValue: "token === 'tk-1'", description: "条件成立" },
        { stepType: 5, opeKey: "code", opeValue: {}, func: "return { doubled: '42' }", description: "自定义代码" },
      ],
    });
    db.prepare("INSERT INTO ui_env_configs (id, project_id, name, base_url, created_at, updated_at) VALUES ('env1','p1','测试环境',?,?,?)").run(baseUrl, new Date().toISOString(), new Date().toISOString());

    const execution = await executeUiCaseReal(db, "p1", "case-ok", { envConfigId: "env1", headless: true });
    expect(Number(execution.status)).toBe(2);
    const results = execution.stepResults as Array<{ status: string; message: string }>;
    expect(results).toHaveLength(8);
    expect(results.every((r) => r.status === "success")).toBe(true);
    expect(results[3].message).toContain("clicked");
    expect(results[5].message).toContain("token");
    expect(results[6].message).toContain("true");
    expect(results[7].message).toContain("doubled");
  }, 120000);

  it("断言失败 → status=3 + 失败截图 + 失败信息", async () => {
    const db = new DatabaseSync(":memory:");
    createAutotestTables(db);
    seedCase(db, {
      caseId: "case-fail",
      envConfigId: "env1",
      details: [
        { stepType: 0, opeKey: "goto", opeValue: { value: "/" } },
        { stepType: 1, opeKey: "assert_text", elementId: "el-out", opeValue: { expected: "wrong-text" } },
      ],
    });
    db.prepare("INSERT INTO ui_env_configs (id, project_id, name, base_url, created_at, updated_at) VALUES ('env1','p1','测试环境',?,?,?)").run(baseUrl, new Date().toISOString(), new Date().toISOString());

    const execution = await executeUiCaseReal(db, "p1", "case-fail", { envConfigId: "env1", headless: true });
    expect(Number(execution.status)).toBe(3);
    expect(String(execution.errorMessage)).toContain("wrong-text");
    const screenshots = execution.screenshots as string[];
    expect(screenshots.length).toBeGreaterThan(0);
  }, 120000);

  it("失败重试（error_retry）后成功", async () => {
    const db = new DatabaseSync(":memory:");
    createAutotestTables(db);
    seedCase(db, {
      caseId: "case-retry",
      envConfigId: "env1",
      retry: 2,
      details: [
        { stepType: 0, opeKey: "goto", opeValue: { value: "/" } },
        { stepType: 1, opeKey: "assert_visible", elementId: "el-user", opeValue: {} },
      ],
    });
    db.prepare("INSERT INTO ui_env_configs (id, project_id, name, base_url, created_at, updated_at) VALUES ('env1','p1','测试环境',?,?,?)").run(baseUrl, new Date().toISOString(), new Date().toISOString());

    const execution = await executeUiCaseReal(db, "p1", "case-retry", { envConfigId: "env1", headless: true });
    expect(Number(execution.status)).toBe(2);
  }, 120000);

  it("备用定位降级：主定位失效时用备用定位", async () => {
    const db = new DatabaseSync(":memory:");
    createAutotestTables(db);
    // 主定位 #missing 不存在，备用 #username 存在
    db.prepare("INSERT INTO ui_pages (id, project_id, name, url, created_at, updated_at) VALUES ('pg1','p1','页面',?,?,?)").run(baseUrl, new Date().toISOString(), new Date().toISOString());
    db.prepare("INSERT INTO ui_elements (id, project_id, page_id, name, locator_type, locator_value, backup_1_type, backup_1_value, created_at, updated_at) VALUES ('el-fallback','p1','pg1','兜底元素','css','#missing','css','#username',?,?)").run(new Date().toISOString(), new Date().toISOString());
    db.prepare("INSERT INTO ui_page_steps (id, project_id, page_id, name, created_at, updated_at) VALUES ('ps1','p1','pg1','步骤',?,?)").run(new Date().toISOString(), new Date().toISOString());
    db.prepare("INSERT INTO ui_page_step_details (id, project_id, page_step_id, step_type, element_id, step_sort, ope_key, ope_value, created_at, updated_at) VALUES ('d0','p1','ps1',0,'',0,'goto',?, ?, ?)").run(JSON.stringify({ value: "/" }), new Date().toISOString(), new Date().toISOString());
    db.prepare("INSERT INTO ui_page_step_details (id, project_id, page_step_id, step_type, element_id, step_sort, ope_key, ope_value, created_at, updated_at) VALUES ('d1','p1','ps1',0,'el-fallback',1,'fill',?, ?, ?)").run(JSON.stringify({ value: "bob" }), new Date().toISOString(), new Date().toISOString());
    db.prepare("INSERT INTO ui_testcases (id, project_id, name, level, status, env_config_id, created_at, updated_at) VALUES ('case-fallback','p1','备用定位','P2','draft','env1',?,?)").run(new Date().toISOString(), new Date().toISOString());
    db.prepare("INSERT INTO ui_case_step_details (id, project_id, test_case_id, page_step_id, case_sort, case_data, error_retry, created_at, updated_at) VALUES ('cs1','p1','case-fallback','ps1',0,'{}',0,?,?)").run(new Date().toISOString(), new Date().toISOString());
    db.prepare("INSERT INTO ui_env_configs (id, project_id, name, base_url, created_at, updated_at) VALUES ('env1','p1','测试环境',?,?,?)").run(baseUrl, new Date().toISOString(), new Date().toISOString());

    const execution = await executeUiCaseReal(db, "p1", "case-fallback", { envConfigId: "env1", headless: true });
    expect(Number(execution.status)).toBe(2);
    const results = execution.stepResults as Array<{ message: string }>;
    expect(results).toHaveLength(2);
    expect(results[1].message).toContain("bob");
  }, 120000);

  it("无步骤用例 → status=2 + 提示", async () => {
    const db = new DatabaseSync(":memory:");
    createAutotestTables(db);
    const ts = new Date().toISOString();
    db.prepare("INSERT INTO ui_testcases (id, project_id, name, level, status, created_at, updated_at) VALUES ('case-empty','p1','空用例','P2','draft',?,?)").run(ts, ts);
    const execution = await executeUiCaseReal(db, "p1", "case-empty", { headless: true });
    expect(Number(execution.status)).toBe(2);
    expect(String(execution.errorMessage)).toContain("无步骤");
  }, 60000);
});
