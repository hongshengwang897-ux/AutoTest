/**
 * UI 步骤映射单测 —— 定位候选 / iframe 分割 / 操作分类 / 断言类型 / 条件求值 / 自定义代码
 */
import { describe, it, expect } from "vitest";
import {
  resolveLocatorCandidates, splitIframePath, isValidCandidate,
  classifyOperation, resolveAssertionType, isPageLevelAssertion,
  parseOpeValue, operationInput, operationTimeout, parseWaitMs,
  evaluateCondition, runCustomCode, parseCustomVariables,
} from "../autotest/ui-step-mapping.js";

describe("resolveLocatorCandidates", () => {
  it("主定位在前，备用依次追加", () => {
    const out = resolveLocatorCandidates({
      locatorType: "css", locatorValue: "#main",
      backup1Type: "xpath", backup1Value: "//div",
      backup2Type: "text", backup2Value: "提交",
    });
    expect(out).toEqual([
      { type: "css", value: "#main", index: null },
      { type: "xpath", value: "//div", index: null },
      { type: "text", value: "提交", index: null },
    ]);
  });
  it("跳过空表达式", () => {
    const out = resolveLocatorCandidates({ locatorType: "css", locatorValue: "#a", backup1Value: "" });
    expect(out).toHaveLength(1);
  });
  it("空 spec 返回空数组", () => {
    expect(resolveLocatorCandidates(null)).toEqual([]);
    expect(resolveLocatorCandidates(undefined)).toEqual([]);
  });
  it("保留下标", () => {
    const out = resolveLocatorCandidates({ locatorType: "css", locatorValue: ".item", locatorIndex: 2 });
    expect(out[0].index).toBe(2);
  });
});

describe("splitIframePath", () => {
  it("支持 >>> 分割", () => {
    expect(splitIframePath("#outer >>> #inner")).toEqual(["#outer", "#inner"]);
  });
  it("支持 >> 分割", () => {
    expect(splitIframePath("#outer >> #inner")).toEqual(["#outer", "#inner"]);
  });
  it("单层与空值", () => {
    expect(splitIframePath("#only")).toEqual(["#only"]);
    expect(splitIframePath("")).toEqual([]);
  });
});

describe("isValidCandidate", () => {
  it("合法类型 + 非空表达式", () => {
    expect(isValidCandidate({ type: "css", value: "#a", index: null })).toBe(true);
    expect(isValidCandidate({ type: "unknown", value: "#a", index: null })).toBe(false);
    expect(isValidCandidate({ type: "css", value: "  ", index: null })).toBe(false);
  });
});

describe("classifyOperation", () => {
  it("页面级操作", () => {
    for (const op of ["goto", "navigate", "reload", "go_back", "wait", "wait_load", "wait_network", "switch_tab", "screenshot"]) {
      expect(classifyOperation(op)).toBe("page");
    }
  });
  it("元素级操作", () => {
    for (const op of ["click", "dblclick", "double_click", "right_click", "fill", "type", "input", "clear", "check", "uncheck", "select", "select_option", "hover", "focus", "press", "upload"]) {
      expect(classifyOperation(op)).toBe("element");
    }
  });
  it("断言操作（前缀式）", () => {
    for (const t of ["visible", "hidden", "enabled", "disabled", "checked", "text", "value", "contain_text", "url", "title", "count"]) {
      expect(classifyOperation(`assert_${t}`)).toBe("assert");
    }
  });
  it("未知操作", () => {
    expect(classifyOperation("frobnicate")).toBe("unknown");
    expect(classifyOperation("")).toBe("unknown");
    expect(classifyOperation("assert_unknown")).toBe("unknown");
  });
});

describe("resolveAssertionType", () => {
  it("前缀式 opeKey", () => {
    expect(resolveAssertionType("assert_text", {})).toBe("text");
    expect(resolveAssertionType("assert_contain_text", {})).toBe("contain_text");
  });
  it("录制器式 opeKey=assert + opeValue.assertion", () => {
    expect(resolveAssertionType("assert", { assertion: "visible" })).toBe("visible");
  });
  it("无法识别返回 null", () => {
    expect(resolveAssertionType("assert", {})).toBeNull();
    expect(resolveAssertionType("assert", { assertion: "bogus" })).toBeNull();
    expect(resolveAssertionType("click", {})).toBeNull();
  });
});

describe("isPageLevelAssertion", () => {
  it("url / title 为页面级", () => {
    expect(isPageLevelAssertion("url")).toBe(true);
    expect(isPageLevelAssertion("title")).toBe(true);
    expect(isPageLevelAssertion("text")).toBe(false);
  });
});

describe("parseOpeValue / operationInput / operationTimeout / parseWaitMs", () => {
  it("parseOpeValue 容错", () => {
    expect(parseOpeValue('{"value":"x"}')).toEqual({ value: "x" });
    expect(parseOpeValue("{}")).toEqual({});
    expect(parseOpeValue("")).toEqual({});
    expect(parseOpeValue("not json")).toEqual({});
    expect(parseOpeValue({ value: "y" })).toEqual({ value: "y" });
  });
  it("operationInput 取值优先级 value > expected > text", () => {
    expect(operationInput({ value: "a", expected: "b" })).toBe("a");
    expect(operationInput({ expected: "b", text: "c" })).toBe("b");
    expect(operationInput({ text: "c" })).toBe("c");
    expect(operationInput({})).toBe("");
  });
  it("operationTimeout 范围钳制", () => {
    expect(operationTimeout({})).toBe(5000);
    expect(operationTimeout({ timeout: 50 })).toBe(100);
    expect(operationTimeout({ timeout: 999999 })).toBe(60000);
    expect(operationTimeout({ timeoutMs: 3000 })).toBe(3000);
  });
  it("parseWaitMs 默认与钳制", () => {
    expect(parseWaitMs(undefined)).toBe(1000);
    expect(parseWaitMs(2500)).toBe(2500);
    expect(parseWaitMs(999999)).toBe(60000);
    expect(parseWaitMs(-5)).toBe(1000);
  });
});

describe("evaluateCondition", () => {
  it("比较与逻辑运算", () => {
    expect(evaluateCondition("a > 1", { a: 2 }).value).toBe(true);
    expect(evaluateCondition("a > 1", { a: 0 }).value).toBe(false);
    expect(evaluateCondition("a === 'x' && b === 1", { a: "x", b: 1 }).value).toBe(true);
  });
  it("拒绝危险语法", () => {
    expect(evaluateCondition("process.env").ok).toBe(false);
    expect(evaluateCondition("a = 1").ok).toBe(false);
    expect(evaluateCondition("() => true").ok).toBe(false);
    expect(evaluateCondition("").ok).toBe(false);
  });
  it("运行时错误返回 ok=false", () => {
    expect(evaluateCondition("missingVar > 1").ok).toBe(false);
  });
});

describe("runCustomCode", () => {
  it("返回值合并回变量", () => {
    const r = runCustomCode("return { token: 'abc', n: 1 }", {});
    expect(r.ok).toBe(true);
    expect(r.merged).toEqual({ token: "abc", n: "1" });
  });
  it("空代码直接成功", () => {
    expect(runCustomCode("", {})).toEqual({ ok: true, merged: {} });
  });
  it("语法错误返回 ok=false", () => {
    expect(runCustomCode("return (", {}).ok).toBe(false);
  });
  it("继承变量作用域", () => {
    const r = runCustomCode("return { doubled: String(base * 2) }", { base: "21" });
    expect(r.merged).toEqual({ doubled: "42" });
  });
});

describe("parseCustomVariables", () => {
  it("JSON 对象转字符串映射", () => {
    expect(parseCustomVariables('{"a":1,"b":"x"}')).toEqual({ a: "1", b: "x" });
  });
  it("非法输入返回空", () => {
    expect(parseCustomVariables("")).toEqual({});
    expect(parseCustomVariables("[]")).toEqual({});
    expect(parseCustomVariables("not json")).toEqual({});
  });
});
