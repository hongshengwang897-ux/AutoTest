/**
 * payloads 单测 —— 路径参数 / 模板渲染 / 提取 source / hook 沙箱
 */
import { describe, it, expect } from "vitest";
import {
  applyPathParams, renderTemplate, flattenKeyValuePairs, valueAtPath,
  extractVariable, runHook,
} from "../autotest/payloads.js";

describe("flattenKeyValuePairs", () => {
  it("展开并跳过 disabled", () => {
    expect(flattenKeyValuePairs([
      { key: "a", value: "1", enabled: true },
      { key: "b", value: "2", enabled: false },
      { key: "c", value: "3" },
    ])).toEqual({ a: "1", c: "3" });
  });
  it("空/undefined 返回空对象", () => {
    expect(flattenKeyValuePairs(undefined)).toEqual({});
    expect(flattenKeyValuePairs([])).toEqual({});
  });
});

describe("applyPathParams", () => {
  it("替换 {param} / { param } / :param", () => {
    expect(applyPathParams("/api/users/{id}", [{ key: "id", value: "42" }])).toBe("/api/users/42");
    expect(applyPathParams("/api/users/{ id }/posts", [{ key: "id", value: "7" }])).toBe("/api/users/7/posts");
    expect(applyPathParams("/api/users/:id/posts/:pid", [
      { key: "id", value: "1" }, { key: "pid", value: "2" },
    ])).toBe("/api/users/1/posts/2");
  });
  it("支持 $var 变量引用", () => {
    expect(applyPathParams("/api/users/{id}", [{ key: "id", value: "$userId" }], { userId: "99" })).toBe("/api/users/99");
    expect(applyPathParams("/api/users/{id}", [{ key: "id", value: "${userId}" }], { userId: "88" })).toBe("/api/users/88");
  });
  it("未知变量保留原样", () => {
    expect(applyPathParams("/api/users/{id}", [{ key: "id", value: "$missing" }], {})).toBe("/api/users/$missing");
  });
  it("无参数返回原 URL", () => {
    expect(applyPathParams("/api/users", [])).toBe("/api/users");
    expect(applyPathParams("", [{ key: "id", value: "1" }])).toBe("");
  });
});

describe("renderTemplate", () => {
  it("{{var}} 与 ${var} 与 $var", () => {
    expect(renderTemplate("{{a}}/{{ b }}", { a: "1", b: "2" })).toBe("1/2");
    expect(renderTemplate("${a}", { a: "x" })).toBe("x");
    expect(renderTemplate("$a", { a: "y" })).toBe("y");
  });
  it("未知变量保留", () => {
    expect(renderTemplate("{{a}}", {})).toBe("{{a}}");
  });
});

describe("valueAtPath / extractVariable", () => {
  const body = { data: { token: "t1", list: [{ id: 1 }, { id: 2 }] } };
  it("valueAtPath 点路径与数组下标", () => {
    expect(valueAtPath(body, "data.token")).toBe("t1");
    expect(valueAtPath(body, "$.data.token")).toBe("t1");
    expect(valueAtPath(body, "data.list[1].id")).toBe(2);
    expect(valueAtPath(body, "data.missing")).toBeUndefined();
  });
  it("extractVariable 默认 response", () => {
    expect(extractVariable("data.token", body, undefined, "response")).toBe("t1");
  });
  it("extractVariable source=request 从请求体取", () => {
    expect(extractVariable("username", undefined, { username: "alice" }, "request")).toBe("alice");
    expect(extractVariable("username", undefined, '{"username":"bob"}', "request")).toBe("bob");
  });
  it("extractVariable 请求体为 JSON 字符串", () => {
    expect(extractVariable("data.token", body, undefined)).toBe("t1");
  });
});

describe("runHook", () => {
  it("纯变量引用直接返回", () => {
    expect(runHook("$token", { token: "abc" })).toBe("abc");
    expect(runHook("${token}", { token: "abc" })).toBe("abc");
    expect(runHook("{{token}}", { token: "abc" })).toBe("abc");
  });
  it("表达式调用自定义函数", () => {
    const funcs = { setup_hook_sleep: (ms: number) => `slept-${ms}` };
    expect(runHook("setup_hook_sleep(2)", {}, funcs)).toBe("slept-2");
  });
  it("返回对象合并", () => {
    expect(runHook("() => ({a:1})", {}, {})).toEqual({ a: 1 });
  });
  it("未知 hook 抛错", () => {
    expect(() => runHook("not_a_function()", {}, {})).toThrow();
  });
});
