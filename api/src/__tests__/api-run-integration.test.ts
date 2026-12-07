/**
 * runApiTest 集成单测 —— 路径参数 / 变量模板 / 提取 source / 18 种断言 / hook / body 类型
 *
 * mock 掉 db.ts（避免真实 SQLite），用 node:http 起回环服务器模拟被测接口。
 */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";

vi.mock("../data/db.js", () => ({
  all: () => [],
  get: () => null,
  insert: () => {},
  update: () => true,
  remove: () => false,
  query: () => [],
  exec: () => 0,
  createId: () => "fixed-id",
  now: () => "2026-01-01T00:00:00.000Z",
}));

import { runApiTest } from "../api-test-runner.js";

let server: http.Server;
let baseUrl = "";

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    if (url.pathname === "/api/users/42") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data: { token: "tk-42", name: "alice", count: 5 } }));
      return;
    }
    if (url.pathname === "/api/echo") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        let received: unknown = body;
        try { received = body ? JSON.parse(body) : null; } catch { received = body; }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ received, method: req.method }));
      });
      return;
    }
    res.writeHead(404); res.end("not found");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("runApiTest - WHartTest 对齐执行语义", () => {
  it("路径参数 {param} 替换 + 变量模板 + 提取 response + 18 种断言", async () => {
    const r = await runApiTest({
      name: "path-param",
      // 无 definition.id 时仍应返回提取结果，不写入不存在的 api_cases。
      method: "GET",
      url: "${base}/api/users/{id}",
      pathParams: [{ key: "id", value: "$userId" }],
      queryParams: [{ key: "q", value: "{{query}}" }],
      variables: { base: baseUrl, userId: "42", query: "hello world" },
      assertions: [
        { source: "status", operator: "equals", expected: "200" },
        { source: "json", operator: "gte", target: "data.count", expected: "1" },
        { source: "json", operator: "type_match", target: "data.name", expected: "str" },
        { source: "json", operator: "length_equal", target: "data.name", expected: "5" },
        { source: "json", operator: "regex_match", target: "data.name", expected: "^ali" },
        { source: "json", operator: "startswith", target: "data.name", expected: "ali" },
      ],
      extractions: [{ variable: "token", path: "data.token", scope: "case" }],
    });
    expect(r.status).toBe("success");
    expect(r.url).toContain("/api/users/42");
    expect(r.url).toContain("q=hello+world");
    expect(r.request_url).toBe(r.url);
    expect(r.extracted_variables).toEqual({ token: "tk-42" });
    const results = r.assertion_results as any[];
    expect(results.every((a) => a.passed)).toBe(true);
  });

  it("提取 source=request 从请求体取值", async () => {
    const r = await runApiTest({
      name: "extract-request",
      method: "POST",
      url: "${base}/api/echo",
      variables: { base: baseUrl },
      bodyType: "json",
      body: JSON.stringify({ username: "bob" }),
      assertions: [{ source: "status", operator: "equals", expected: "200" }],
      extractions: [
        { variable: "reqUser", path: "username", scope: "case" },
        { variable: "echoed", path: "received.username", scope: "case" },
      ],
      extractMeta: { reqUser: { source: "request" } },
    });
    expect(r.status).toBe("success");
  });

  it("setup/teardown hook 执行不破坏结果", async () => {
    const r = await runApiTest({
      name: "hooks",
      method: "GET",
      url: "${base}/api/users/42",
      variables: { base: baseUrl },
      setupHooks: ["() => ({ setupFlag: 'on' })"],
      teardownHooks: ["() => ({ teardownFlag: 'done' })"],
      assertions: [{ source: "status", operator: "equals", expected: "200" }],
    });
    expect(r.status).toBe("success");
  });

  it("form-data body 类型", async () => {
    const r = await runApiTest({
      name: "form-data",
      method: "POST",
      url: "${base}/api/echo",
      variables: { base: baseUrl },
      bodyType: "form-data",
      body: "a=1&b=2",
      assertions: [{ source: "status", operator: "equals", expected: "200" }],
    });
    expect(r.status).toBe("success");
  });

  it("断言失败 → status=failed + 错误信息", async () => {
    const r = await runApiTest({
      name: "fail-assert",
      method: "GET",
      url: "${base}/api/users/42",
      variables: { base: baseUrl },
      assertions: [{ source: "json", operator: "equals", target: "data.name", expected: "bob" }],
    });
    expect(r.status).toBe("failed");
    expect(r.error_message).toContain("期望 bob");
  });
});
