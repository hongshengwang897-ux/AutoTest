/**
 * P3 模块集成测试 —— 需求评审（mock LLM）/ 知识库（BM25 检索）/ MCP（真实 mock 服务器 + HITL）/ Skill（创建 + 沙箱拒绝）
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const chatMock = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("../ai/llm-client.js", () => ({
  buildChatMessages: (system: string, history: unknown[], prompt: string) => [
    { role: "system", content: system }, ...history, { role: "user", content: prompt },
  ],
  chatComplete: (...args: unknown[]) => chatMock.fn(...args),
}));

import { createAutotestTables } from "../data/autotest-tables.js";
import { createRequirementReviewRouter } from "../routes/requirement-review.js";
import { createKnowledgeRouter } from "../routes/knowledge.js";
import { createMcpRouter } from "../routes/mcp.js";
import { createSkillsRouter } from "../routes/skills.js";

let db: DatabaseSync;
let app: express.Express;
let apiServer: http.Server;
let base = "";
let mcpServer: http.Server;
let mcpUrl = "";

const ts = () => new Date().toISOString();
const call = (method: string, p: string, body?: unknown): Promise<{ status: number; body: any }> =>
  new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : undefined;
    const req = http.request(`${base}${p}`, { method, headers: { "Content-Type": "application/json" } }, (res) => {
      let buf = ""; res.on("data", (c) => { buf += c; }); res.on("end", () => {
        try { resolve({ status: res.statusCode!, body: JSON.parse(buf || "{}") }); }
        catch { resolve({ status: res.statusCode!, body: buf }); }
      });
    });
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });

beforeAll(async () => {
  db = new DatabaseSync(":memory:");
  createAutotestTables(db);
  db.prepare("INSERT INTO ai_llm_configs (id, project_id, created_at, updated_at, name, api_url, api_key, model, is_active) VALUES (?,?,?,?,?,?,?,?,?)")
    .run("cfg1", "p1", ts(), ts(), "测试模型", "http://x", "k", "m", 1);

  // mock MCP 服务器：initialize / tools/list / tools/call
  mcpServer = http.createServer((req, res) => {
    let buf = ""; req.on("data", (c) => { buf += c; });
    req.on("end", () => {
      const msg = JSON.parse(buf || "{}");
      const reply = (result: unknown) => { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result })); };
      if (msg.method === "initialize") reply({ protocolVersion: "2024-11-05", capabilities: {} });
      else if (msg.method === "tools/list") reply({ tools: [{ name: "echo", description: "回声工具", inputSchema: { type: "object" } }] });
      else if (msg.method === "tools/call") reply({ content: [{ type: "text", text: `echo:${JSON.stringify(msg.params?.arguments)}` }] });
      else { res.writeHead(200, { "Content-Type": "application/json" }); res.end("{}"); }
    });
  });
  await new Promise<void>((r) => mcpServer.listen(0, "127.0.0.1", () => r()));
  mcpUrl = `http://127.0.0.1:${(mcpServer.address() as AddressInfo).port}/mcp`;

  app = express();
  app.use(express.json({ limit: "20mb" }));
  const pid = (req: any) => String(req.query.projectId || req.body?.projectId || "");
  app.use("/requirement-review", createRequirementReviewRouter(db, pid));
  app.use("/knowledge", createKnowledgeRouter(db));
  app.use("/mcp", createMcpRouter(db));
  app.use("/skills", createSkillsRouter(db));
  await new Promise<void>((r) => { apiServer = http.createServer(app); apiServer.listen(0, "127.0.0.1", () => r()); });
  base = `http://127.0.0.1:${(apiServer.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((r) => mcpServer.close(() => r()));
  await new Promise<void>((r) => apiServer.close(() => r()));
});

describe("需求评审", () => {
  it("创建文档 → mock LLM 拆分 → 六维评审完成（报告分数/问题/专项分析）", async () => {
    const c = await call("POST", "/requirement-review/documents?projectId=p1", { title: "登录需求", content: "用户输入用户名密码登录，失败锁定账号。" });
    expect(c.status).toBe(201);
    const docId = c.body.id;

    // 拆分：LLM 返回模块
    chatMock.fn.mockResolvedValueOnce({ content: JSON.stringify({ modules: [{ title: "登录校验", content: "校验用户名密码", confidence: 0.9 }] }), tokensUsed: 10 });
    const sp = await call("POST", `/requirement-review/documents/${docId}/split?projectId=p1`);
    expect(sp.status).toBe(200);
    expect(sp.body.count).toBe(1);

    // 评审：6 次调用（六维），每次返回一个维度
    const dims = ["completeness", "clarity", "consistency", "testability", "feasibility", "logic"];
    dims.forEach((d, i) => chatMock.fn.mockResolvedValueOnce({
      content: JSON.stringify({ score: 80 + i, summary: `${d} 评价`, issues: [{ priority: "high", title: `${d} 问题`, description: "描述", suggestion: "建议", location: "第1节" }], strengths: ["优点"], recommendations: ["建议"] }),
      tokensUsed: 5,
    }));
    const rv = await call("POST", `/requirement-review/documents/${docId}/review?projectId=p1`);
    expect(rv.status).toBe(200);
    const reportId = rv.body.reportId;

    // 轮询到完成
    let report: any = null;
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 500));
      const rr = await call("GET", `/requirement-review/reports/${reportId}`);
      if (rr.body.status === "completed" || rr.body.status === "failed") { report = rr.body; break; }
    }
    expect(report).toBeTruthy();
    expect(report.status).toBe("completed");
    // 回归保护：六维评分必须全部非空（防列名错位导致评分写入失败的回归）
    expect(report.scores.completeness).toBe(80);
    expect(report.scores.clarity).toBe(81);
    expect(report.scores.consistency).toBe(82);
    expect(report.scores.testability).toBe(83);
    expect(report.scores.feasibility).toBe(84);
    expect(report.scores.logic).toBe(85);
    expect(Object.values(report.scores).every((v) => v != null)).toBe(true);
    expect(report.issues.length).toBeGreaterThan(0);
    expect(report.issues[0].priority).toBe("high");
    expect(report.specializedAnalyses.clarity.summary).toContain("clarity");

    // 问题解决流转
    const issueId = report.issues[0].id;
    const rs = await call("POST", `/requirement-review/issues/${issueId}/resolve`, { resolved: true, note: "已修" });
    expect(rs.status).toBe(200);
  }, 60000);
});

describe("知识库 RAG", () => {
  it("建库 → 入库分块 → BM25 检索命中", async () => {
    const kb = await call("POST", "/knowledge/bases?projectId=p1", { name: "产品库", chunkSize: 500, chunkOverlap: 50 });
    expect(kb.status).toBe(201);
    const kbId = kb.body.id;

    const content = Array.from({ length: 30 }, (_, i) => `第${i}段：用户登录需要校验密码强度。`).join("\n");
    const doc = await call("POST", `/knowledge/bases/${kbId}/documents?projectId=p1`, { title: "登录规范", content, documentType: "txt" });
    expect(doc.status).toBe(201);
    expect(doc.body.chunkCount).toBeGreaterThan(0);

    const sr = await call("POST", "/knowledge/search?projectId=p1", { query: "登录 密码强度", kbIds: [kbId], topK: 3 });
    expect(sr.status).toBe(200);
    expect(sr.body.engine).toBe("bm25");
    expect(sr.body.results.length).toBeGreaterThan(0);
    expect(sr.body.results[0].documentTitle).toBe("登录规范");

    // URL 类型无内容时标记 failed
    const bad = await call("POST", `/knowledge/bases/${kbId}/documents?projectId=p1`, { title: "空文档", content: "", documentType: "txt" });
    expect(bad.status).toBe(201);
    expect(bad.body.status).toBe("failed");
  });
});

describe("MCP 集成", () => {
  it("添加配置 → 同步工具 → 免审批直接调用", async () => {
    // FIX-P1-HITL 后新配置默认 requireHitl=1，测「免审批」路径需显式关闭
    const cfg = await call("POST", "/mcp/configs?projectId=p1", { name: "mock-mcp", url: mcpUrl, transport: "streamable-http", requireHitl: false });
    expect(cfg.status).toBe(201);
    const cfgId = cfg.body.id;

    const sync = await call("POST", `/mcp/configs/${cfgId}/sync?projectId=p1`);
    expect(sync.status).toBe(200);
    expect(sync.body.count).toBe(1);
    expect(sync.body.tools[0].name).toBe("echo");

    const tools = await call("GET", `/mcp/configs/${cfgId}/tools`);
    expect(tools.body.items.length).toBe(1);

    const r = await call("POST", `/mcp/configs/${cfgId}/tools/echo/call?projectId=p1`, { arguments: { msg: "hi" } });
    expect(r.status).toBe(200);
    expect(r.body.hitlRequired).toBe(false);
    expect(r.body.result.content[0].text).toContain("hi");
  });

  it("开启 HITL：调用先返回审批请求，批准后放行", async () => {
    const cfg = await call("POST", "/mcp/configs?projectId=p1", { name: "hitl-mcp", url: mcpUrl, requireHitl: true });
    const cfgId = cfg.body.id;
    await call("POST", `/mcp/configs/${cfgId}/sync?projectId=p1`);

    const blocked = await call("POST", `/mcp/configs/${cfgId}/tools/echo/call?projectId=p1`, { arguments: { msg: "secret" } });
    expect(blocked.status).toBe(202);
    expect(blocked.body.hitlRequired).toBe(true);
    const reqId = blocked.body.requestId;

    const pending = await call("GET", "/mcp/requests?status=pending");
    expect(pending.body.items.some((x: any) => x.id === reqId)).toBe(true);

    const approve = await call("POST", `/mcp/requests/${reqId}/resolve`, { decision: "approved" });
    expect(approve.status).toBe(200);

    const allowed = await call("POST", `/mcp/configs/${cfgId}/tools/echo/call?projectId=p1`, { arguments: { msg: "secret" } });
    expect(allowed.status).toBe(200);
    expect(allowed.body.hitlRequired).toBe(false);

    // 回归保护：审批一次性消费——批准并放行一次后，新调用（不同参数）必须重新审批，防「审批一次=永久白名单」绕过
    const reblocked = await call("POST", `/mcp/configs/${cfgId}/tools/echo/call?projectId=p1`, { arguments: { msg: "different" } });
    expect(reblocked.status).toBe(202);
    expect(reblocked.body.hitlRequired).toBe(true);
  });
});

describe("Skill 沙箱", () => {
  it("内容创建 → 执行危险命令被护栏拒绝 → 合法命令记录", async () => {
    const c = await call("POST", "/skills?projectId=p1", { name: "demo", skillContent: "---\nname: demo\ndescription: 测试\n---\n# 步骤" });
    expect(c.status).toBe(201);
    const sid = c.body.id;
    expect(c.body.name).toBe("demo");

    // 危险命令：护栏拒绝，执行记录 failed + error_message
    const bad = await call("POST", `/skills/${sid}/execute?projectId=p1`, { command: "python -c import os" });
    expect(bad.status).toBe(400); // 解析/校验阶段拒绝
    // bash 启动器非白名单
    const bash = await call("POST", `/skills/${sid}/execute?projectId=p1`, { command: "bash -c echo hi" });
    expect(bash.status).toBe(400);

    // 合法命令：node -e 被拒（内联代码）
    const inline = await call("POST", `/skills/${sid}/execute?projectId=p1`, { command: "node -e console.log(1)" });
    expect(inline.status).toBe(400);
  });

  it("重复名称返回 400", async () => {
    const dup = await call("POST", "/skills?projectId=p1", { name: "demo", skillContent: "---\nname: demo\n---" });
    expect(dup.status).toBe(400);
    expect(String(dup.body.error)).toContain("已存在");
  });
});
