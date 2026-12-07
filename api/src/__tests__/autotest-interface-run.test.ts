/**
 * 接口调试定义构造单测 —— buildRunDefinition / mapValidatorsToAssertions
 */
import { describe, it, expect } from "vitest";
import { buildRunDefinition, mapValidatorsToAssertions, mapComparator } from "../routes/autotest-interface-run.js";

describe("mapValidatorsToAssertions", () => {
  it("AutoTest 风格 {eq:[status_code,200]}", () => {
    const out = mapValidatorsToAssertions([{ eq: ["status_code", 200] }]);
    expect(out).toEqual([{ source: "status", operator: "equals", expected: "200" }]);
  });
  it("AutoTest 风格 {eq:[data.token,xxx]}", () => {
    const out = mapValidatorsToAssertions([{ eq: ["data.token", "abc"] }]);
    expect(out).toEqual([{ source: "json", operator: "equals", target: "data.token", expected: "abc" }]);
  });
  it("httprunner 风格 {check,expect,comparator}", () => {
    const out = mapValidatorsToAssertions([{ check: "data.count", expect: 5, comparator: "gte" }]);
    expect(out).toEqual([{ source: "json", operator: "gte", target: "data.count", expected: "5" }]);
  });
  it("httprunner 风格 status_code", () => {
    const out = mapValidatorsToAssertions([{ check: "status_code", expect: 404, comparator: "eq" }]);
    expect(out).toEqual([{ source: "status", operator: "equals", expected: "404" }]);
  });
  it("无断言默认 status_code eq 200", () => {
    const out = mapValidatorsToAssertions([]);
    expect(out).toEqual([{ source: "status", operator: "equals", expected: "200" }]);
  });
  it("跳过非法条目", () => {
    const out = mapValidatorsToAssertions([null, "x", { foo: 1 }, { eq: ["status_code", 200] }]);
    expect(out).toHaveLength(1);
  });
});

describe("mapComparator", () => {
  it("别名归一化", () => {
    expect(mapComparator("eq")).toBe("equals");
    expect(mapComparator("ne")).toBe("not_equals");
    expect(mapComparator("gt")).toBe("greater_than");
    expect(mapComparator("ge")).toBe("gte");
    expect(mapComparator("lte")).toBe("lte");
  });
  it("未知比较器原样小写返回", () => {
    expect(mapComparator("custom")).toBe("custom");
  });
});

describe("buildRunDefinition", () => {
  const baseRow = {
    id: "i1", project_id: "p1", name: "登录接口", method: "post", url: "/api/login",
    headers: '[{"key":"X","value":"1"}]', params: '[{"key":"q","value":"a"}]',
    path_params: '[{"key":"id","value":"9"}]', body: '{"type":"json","content":"{\\"u\\":1}"}',
    variables: '{"a":"1"}', validators: '[{"eq":["status_code",200]}]',
    setup_hooks: '["setupA()"]', teardown_hooks: '["teardownA()"]',
    extract: '{"token":"data.token"}', extract_meta: '{"token":{"source":"response"}}',
  };
  it("请求体为空时回退接口行定义", () => {
    const def = buildRunDefinition(baseRow, {});
    expect(def.method).toBe("POST");
    expect(def.url).toBe("/api/login");
    expect(def.headers).toEqual([{ key: "X", value: "1" }]);
    expect(def.queryParams).toEqual([{ key: "q", value: "a" }]);
    expect(def.pathParams).toEqual([{ key: "id", value: "9" }]);
    expect(def.bodyType).toBe("json");
    expect(def.body).toBe('{"u":1}');
    expect(def.variables).toEqual({ a: "1" });
    expect(def.setupHooks).toEqual(["setupA()"]);
    expect(def.teardownHooks).toEqual(["teardownA()"]);
    expect(def.extractions).toEqual([{ variable: "token", path: "data.token", scope: "case" }]);
    expect(def.extractMeta).toEqual({ token: { source: "response" } });
    expect(def.assertions).toEqual([{ source: "status", operator: "equals", expected: "200" }]);
  });
  it("请求体覆盖接口行定义", () => {
    const def = buildRunDefinition(baseRow, {
      method: "get", url: "/override",
      headers: [{ key: "H", value: "2" }],
      params: [{ key: "p", value: "3" }],
      pathParams: [{ key: "id", value: "7" }],
      variables: { b: "2" },
      setupHooks: ["setupB()"], teardownHooks: ["teardownB()"],
      extract: { other: "x.y" }, extractMeta: { other: { source: "request" } },
    });
    expect(def.method).toBe("GET");
    expect(def.url).toBe("/override");
    expect(def.headers).toEqual([{ key: "H", value: "2" }]);
    expect(def.queryParams).toEqual([{ key: "p", value: "3" }]);
    expect(def.pathParams).toEqual([{ key: "id", value: "7" }]);
    expect(def.variables).toEqual({ a: "1", b: "2" }); // 行变量与请求变量合并
    expect(def.setupHooks).toEqual(["setupB()"]);
    expect(def.teardownHooks).toEqual(["teardownB()"]);
    expect(def.extractions).toEqual([
      { variable: "token", path: "data.token", scope: "case" },
      { variable: "other", path: "x.y", scope: "case" },
    ]);
    expect(def.extractMeta).toEqual({ token: { source: "response" }, other: { source: "request" } });
  });
  it("body.type=form 映射 bodyType=form", () => {
    const row = { ...baseRow, body: '{"type":"form","content":[{"key":"k","value":"v"}]}' };
    const def = buildRunDefinition(row, {});
    expect(def.bodyType).toBe("form");
    expect(def.body).toBe('[{"key":"k","value":"v"}]');
  });
  it("body.type=none 映射 bodyType=none 且 body 空", () => {
    const row = { ...baseRow, body: '{"type":"none","content":null}' };
    const def = buildRunDefinition(row, {});
    expect(def.bodyType).toBe("none");
    expect(def.body).toBe("");
  });
  it("请求体 body 优先覆盖行定义，并支持结构化、裸 JSON 与字符串", () => {
    const structured = buildRunDefinition(baseRow, { body: { type: "json", content: '{"u":2}' } });
    expect(structured.bodyType).toBe("json");
    expect(structured.body).toBe('{"u":2}');

    const rawJson = buildRunDefinition(baseRow, { body: { user: "alice" } });
    expect(rawJson.bodyType).toBe("json");
    expect(rawJson.body).toContain('"user": "alice"');

    const text = buildRunDefinition(baseRow, { body: "plain override" });
    expect(text.bodyType).toBe("text");
    expect(text.body).toBe("plain override");
  });
  it("body.type=none 请求体覆盖行定义并清空 body", () => {
    const def = buildRunDefinition(baseRow, { body: { type: "none", content: null } });
    expect(def.bodyType).toBe("none");
    expect(def.body).toBe("");
  });
  it("空 body 解析为 text", () => {
    const row = { ...baseRow, body: "plain" };
    const def = buildRunDefinition(row, {});
    expect(def.bodyType).toBe("text");
    expect(def.body).toBe("plain");
  });
});
