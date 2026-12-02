import { describe, it, expect } from "vitest";
import { buildApiCasePrompt, buildUiCasePrompt, parseModelJson, shouldStopRepair } from "../routes/ai-orchestrator.js";

describe("buildApiCasePrompt", () => {
  it("includes interface summary and envs and requests JSON only", () => {
    const iface = {
      name: "登录", method: "POST", url: "/api/login",
      headers: [{ key: "Content-Type", value: "application/json" }],
      params: [], body: { username: "{{user}}" },
    };
    const prompt = buildApiCasePrompt(iface, ["dev", "prod"], "重点校验 401");
    expect(prompt).toContain("登录");
    expect(prompt).toContain("POST");
    expect(prompt).toContain("/api/login");
    expect(prompt).toContain("dev");
    expect(prompt).toContain("prod");
    expect(prompt).toContain("重点校验 401");
    expect(prompt).toContain("JSON");
    expect(prompt).toContain("priority");
    expect(prompt).toContain("validators");
  });

  it("works with empty userHint", () => {
    const prompt = buildApiCasePrompt({ name: "x", method: "GET", url: "/x", headers: [], params: [], body: {} }, [], "");
    expect(prompt).toContain("GET");
  });
});

describe("buildUiCasePrompt", () => {
  it("lists elements and requests step schema", () => {
    const elements = [
      { name: "登录按钮", locatorType: "css", locatorValue: "#login" },
      { name: "用户名", locatorType: "xpath", locatorValue: "//input[1]" },
    ];
    const prompt = buildUiCasePrompt({ name: "登录页", url: "/login" }, elements, "先填用户名");
    expect(prompt).toContain("登录页");
    expect(prompt).toContain("登录按钮");
    expect(prompt).toContain("#login");
    expect(prompt).toContain("xpath");
    expect(prompt).toContain("pageStepName");
    expect(prompt).toContain("opeKey");
    expect(prompt).toContain("先填用户名");
  });
});

describe("parseModelJson", () => {
  it("parses a fenced json code block", () => {
    const text = '前言\n```json\n{"name":"a","priority":"P2"}\n```\n后记';
    expect(parseModelJson(text)).toEqual({ name: "a", priority: "P2" });
  });

  it("parses a bare balanced object", () => {
    const text = '模型说: {"name":"b","steps":[{"name":"s"}]} 完毕';
    expect(parseModelJson(text)).toEqual({ name: "b", steps: [{ name: "s" }] });
  });

  it("returns null on invalid input", () => {
    expect(parseModelJson("no json here")).toBeNull();
    expect(parseModelJson('{"name":')).toBeNull();
    expect(parseModelJson("")).toBeNull();
  });
});

describe("shouldStopRepair", () => {
  it("stops at maxAttempts (default 5)", () => {
    expect(shouldStopRepair(4)).toBe(false);
    expect(shouldStopRepair(5)).toBe(true);
    expect(shouldStopRepair(6)).toBe(true);
    expect(shouldStopRepair(3, 3)).toBe(true);
  });
});
