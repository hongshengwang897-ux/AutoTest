/**
 * 功能用例执行集成测试 —— 三种执行模式（hybrid / script_only / ai_only）
 *
 * mock LLM 客户端（ai_only 生成 + hybrid 诊断），
 * 真实 Playwright 执行 UI 步骤（本地 HTTP 页面），内存 SQLite。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { DatabaseSync } from "node:sqlite";

// mock LLM：ai_only 返回生成的步骤 JSON；hybrid 诊断返回固定文本
const chatMock = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("../ai/llm-client.js", () => ({
  buildChatMessages: (system: string, history: unknown[], prompt: string) => [
    { role: "system", content: system },
    ...history,
    { role: "user", content: prompt },
  ],
  chatComplete: (...args: unknown[]) => chatMock.fn(...args),
}));

import { createAutotestTables } from "../data/autotest-tables.js";
import { createTestcaseExecuteRouter } from "../routes/testcase-execute.js";

const PAGE_HTML = `<!DOCTYPE html><html><body>
  <input id="username" /><button id="btn" onclick="document.getElementById('out').textContent='ok'">提交</button><div id="out"></div>
</body></html>`;

let server: http.Server;
let baseUrl = "";
let db: DatabaseSync;
let app: express.Express;
let apiServer: http.Server;

const ts = () => new Date().toISOString();

function seedFunctionalCase(id: string, steps: Array<{ description: string; expectedResult: string }>): void {
  db.prepare("INSERT INTO testcases (id, project_id, created_at, updated_at, module_id, name, precondition, level, test_type, review_status, notes, ui_testcase_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(id, "p1", ts(), ts(), "", "功能用例", "", "P0", "functional", "approved", "", "");
  const insert = db.prepare("INSERT INTO testcase_steps (id, project_id, created_at, updated_at, testcase_id, step_number, description, expected_result) VALUES (?,?,?,?,?,?,?,?)");
  steps.forEach((s, i) => insert.run(`st-${id}-${i}`, "p1", ts(), ts(), id, i + 1, s.description, s.expectedResult));
}

/** 绑定的 UI 用例：goto + click + assert_text */
function seedUiCase(id: string, assertExpected: string): void {
  db.prepare("INSERT INTO ui_pages (id, project_id, created_at, updated_at, name, url) VALUES (?,?,?,?,?,?)").run(`pg-${id}`, "p1", ts(), ts(), "页面", baseUrl);
  db.prepare("INSERT INTO ui_elements (id, project_id, page_id, created_at, updated_at, name, locator_type, locator_value) VALUES (?,?,?,?,?,?,?,?)").run(`el-btn-${id}`, "p1", `pg-${id}`, ts(), ts(), "按钮", "css", "#btn");
  db.prepare("INSERT INTO ui_elements (id, project_id, page_id, created_at, updated_at, name, locator_type, locator_value) VALUES (?,?,?,?,?,?,?,?)").run(`el-out-${id}`, "p1", `pg-${id}`, ts(), ts(), "输出", "css", "#out");
  db.prepare("INSERT INTO ui_page_steps (id, project_id, page_id, created_at, updated_at, name) VALUES (?,?,?,?,?,?)").run(`ps-${id}`, "p1", `pg-${id}`, ts(), ts(), "主流程");
  const detail = db.prepare("INSERT INTO ui_page_step_details (id, project_id, page_step_id, step_type, element_id, step_sort, ope_key, ope_value, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)");
  detail.run(`d0-${id}`, "p1", `ps-${id}`, 0, "", 0, "goto", JSON.stringify({ value: baseUrl }), ts(), ts());
  detail.run(`d1-${id}`, "p1", `ps-${id}`, 0, `el-btn-${id}`, 1, "click", "{}", ts(), ts());
  detail.run(`d2-${id}`, "p1", `ps-${id}`, 1, `el-out-${id}`, 2, "assert_text", JSON.stringify({ expected: assertExpected }), ts(), ts());
  db.prepare("INSERT INTO ui_testcases (id, project_id, created_at, updated_at, name, level, status) VALUES (?,?,?,?,?,?,?)").run(id, "p1", ts(), ts(), "UI 用例", "P2", "draft");
  db.prepare("INSERT INTO ui_case_step_details (id, project_id, created_at, updated_at, test_case_id, page_step_id, case_sort, case_data, error_retry) VALUES (?,?,?,?,?,?,?,?,?)").run(`cs-${id}`, "p1", ts(), ts(), id, `ps-${id}`, 0, "{}", 0);
}

async function post(path: string, body: unknown): Promise<{ status: number; body: any }> {
  const res = await fetch(`http://127.0.0.1:${(apiServer.address() as AddressInfo).port}${path}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

/** 等待执行记录到终态（最多 60s） */
async function waitTerminal(executionId: string): Promise<Record<string, any>> {
  for (let i = 0; i < 120; i += 1) {
    const row = db.prepare("SELECT * FROM ui_executions WHERE id=?").get(executionId) as Record<string, any> | undefined;
    if (row && Number(row.status) >= 2) return row;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("执行超时未到终态");
}

beforeAll(async () => {
  server = http.createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(PAGE_HTML);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  db = new DatabaseSync(":memory:");
  createAutotestTables(db);
  // 激活 LLM 配置（mock 不会真的请求）
  db.prepare("INSERT INTO ai_llm_configs (id, project_id, created_at, updated_at, name, api_url, api_key, model, is_active) VALUES (?,?,?,?,?,?,?,?,?)")
    .run("cfg1", "p1", ts(), ts(), "测试模型", "http://localhost:9/v1", "key", "test-model", 1);

  app = express();
  app.use(express.json());
  app.use("/api/testcase-center", createTestcaseExecuteRouter(db, (req: any) => String(req.query.projectId || req.body?.projectId || "")));
  apiServer = http.createServer(app);
  await new Promise<void>((resolve) => { apiServer.listen(0, "127.0.0.1", resolve); });
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await new Promise<void>((resolve) => apiServer.close(() => resolve()));
});

describe("功能用例执行 - 三种模式", () => {
  it("script_only：执行绑定的 UI 用例成功", async () => {
    seedUiCase("ui-script", "ok");
    seedFunctionalCase("fc-script", [{ description: "提交", expectedResult: "输出 ok" }]);
    const r = await post("/api/testcase-center/testcases/fc-script/execute?projectId=p1", {
      executionMode: "script_only", uiTestCaseId: "ui-script",
    });
    expect(r.status).toBe(200);
    expect(r.body.executionId).toBeTruthy();
    const row = await waitTerminal(r.body.executionId);
    expect(Number(row.status)).toBe(2);
  }, 90000);

  it("hybrid：执行失败后 AI 诊断追加到日志", async () => {
    seedUiCase("ui-hybrid", "期望但不会出现");
    seedFunctionalCase("fc-hybrid", [{ description: "提交", expectedResult: "输出 期望但不会出现" }]);
    chatMock.fn.mockResolvedValue({ content: "① 原因：断言文本不匹配 ② 建议：修正期望值", tokensUsed: 10 });
    const r = await post("/api/testcase-center/testcases/fc-hybrid/execute?projectId=p1", {
      executionMode: "hybrid", uiTestCaseId: "ui-hybrid",
    });
    expect(r.status).toBe(200);
    const row = await waitTerminal(r.body.executionId);
    expect(Number(row.status)).toBe(3);
    // AI 诊断在终态回写后异步追加，需轮询等待
    let log = String(row.log);
    for (let i = 0; i < 40 && !log.includes("[AI 诊断]"); i += 1) {
      await new Promise((r2) => setTimeout(r2, 500));
      const fresh = db.prepare("SELECT log FROM ui_executions WHERE id=?").get(r.body.executionId) as Record<string, any> | undefined;
      log = String(fresh?.log || "");
    }
    expect(log).toContain("[AI 诊断]");
    expect(log).toContain("断言文本不匹配");
  }, 90000);

  it("ai_only：LLM 生成步骤 → 执行成功 → 勾选时绑定 UI 用例", async () => {
    seedFunctionalCase("fc-ai", [{ description: "打开页面并提交", expectedResult: "输出 ok" }]);
    chatMock.fn.mockResolvedValue({
      content: JSON.stringify({
        name: "AI 生成的 UI 用例", pageName: "测试页面", url: baseUrl,
        steps: [
          { stepType: 0, opeKey: "goto", opeValue: { value: "/" }, description: "打开页面" },
          { stepType: 0, opeKey: "click", locatorType: "css", locatorValue: "#btn", opeValue: {}, description: "点提交" },
          { stepType: 1, opeKey: "assert_text", locatorType: "css", locatorValue: "#out", opeValue: { expected: "ok" }, description: "断言输出" },
        ],
      }),
      tokensUsed: 100,
    });
    const r = await post("/api/testcase-center/testcases/fc-ai/execute?projectId=p1", {
      executionMode: "ai_only", generatePlaywrightScript: true,
    });
    expect(r.status).toBe(200);
    expect(r.body.uiTestCaseId).toBeTruthy();
    // 功能用例已绑定生成的 UI 用例
    const bound = db.prepare("SELECT ui_testcase_id, execution_mode FROM testcases WHERE id=?").get("fc-ai") as Record<string, any>;
    expect(String(bound.ui_testcase_id)).toBe(r.body.uiTestCaseId);
    expect(String(bound.execution_mode)).toBe("ai_only");
    // 执行成功
    const row = await waitTerminal(r.body.executionId);
    expect(Number(row.status)).toBe(2);
    // 生成的 UI 资产存在
    const page = db.prepare("SELECT COUNT(*) n FROM ui_pages WHERE project_id='p1'").get() as { n: number };
    expect(page.n).toBeGreaterThanOrEqual(1);
  }, 90000);

  it("ai_only 未勾选生成资产 → 执行后清理生成的 UI 记录", async () => {
    seedFunctionalCase("fc-ai-clean", [{ description: "提交", expectedResult: "ok" }]);
    chatMock.fn.mockResolvedValue({
      content: JSON.stringify({
        name: "临时 UI 用例", pageName: "临时页面", url: baseUrl,
        steps: [{ stepType: 0, opeKey: "goto", opeValue: { value: "/" }, description: "打开" }],
      }),
      tokensUsed: 50,
    });
    const r = await post("/api/testcase-center/testcases/fc-ai-clean/execute?projectId=p1", {
      executionMode: "ai_only", generatePlaywrightScript: false,
    });
    expect(r.status).toBe(200);
    await waitTerminal(r.body.executionId);
    // 生成的 UI 用例已被清理
    const left = db.prepare("SELECT COUNT(*) n FROM ui_testcases WHERE id=?").get(r.body.uiTestCaseId) as { n: number };
    expect(left.n).toBe(0);
    // 功能用例未绑定
    const bound = db.prepare("SELECT ui_testcase_id FROM testcases WHERE id=?").get("fc-ai-clean") as Record<string, any>;
    expect(String(bound.ui_testcase_id)).toBe("");
  }, 90000);

  it("缺 LLM 配置时 ai_only 返回 400", async () => {
    seedFunctionalCase("fc-nollm", []);
    db.prepare("UPDATE ai_llm_configs SET is_active=0 WHERE id='cfg1'").run();
    const r = await post("/api/testcase-center/testcases/fc-nollm/execute?projectId=p1", { executionMode: "ai_only" });
    expect(r.status).toBe(400);
    expect(String(r.body.error)).toContain("LLM");
    db.prepare("UPDATE ai_llm_configs SET is_active=1 WHERE id='cfg1'").run();
  }, 30000);

  it("hybrid/script_only 缺绑定 UI 用例时返回 400", async () => {
    seedFunctionalCase("fc-nobind", []);
    const r = await post("/api/testcase-center/testcases/fc-nobind/execute?projectId=p1", { executionMode: "script_only" });
    expect(r.status).toBe(400);
    expect(String(r.body.error)).toContain("绑定");
  }, 30000);
});
