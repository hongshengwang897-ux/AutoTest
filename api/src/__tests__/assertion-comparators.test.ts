/**
 * 断言比较器单测 —— 对齐 WHartTest validators.py 的 18 种比较器
 */
import { describe, it, expect } from "vitest";
import { compare, typeName, lengthOf } from "../assertion-utils.js";

describe("compare - 既有 9 种（不破坏）", () => {
  it("equals / not_equals", () => {
    expect(compare(200, "equals", "200")).toBe(true);
    expect(compare(201, "equals", "200")).toBe(false);
    expect(compare(201, "not_equals", "200")).toBe(true);
  });
  it("contains / not_contains", () => {
    expect(compare("hello world", "contains", "world")).toBe(true);
    expect(compare("hello", "contains", "world")).toBe(false);
    expect(compare("hello", "not_contains", "world")).toBe(true);
  });
  it("exists / not_exists", () => {
    expect(compare("x", "exists", "")).toBe(true);
    expect(compare(null, "exists", "")).toBe(false);
    expect(compare(undefined, "not_exists", "")).toBe(true);
  });
  it("greater_than / less_than", () => {
    expect(compare(300, "greater_than", "200")).toBe(true);
    expect(compare(100, "less_than", "200")).toBe(true);
  });
  it("matches 正则 + ReDoS 防护", () => {
    expect(compare("abc123", "matches", "^[a-z]+\\d+$")).toBe(true);
    expect(compare("abc123", "matches", "(a+)+$")).toBe(false);
    expect(compare("abc", "matches", "x".repeat(300))).toBe(false);
  });
});

describe("compare - WHartTest 新增 9 种", () => {
  it("gte / lte", () => {
    expect(compare(200, "gte", "200")).toBe(true);
    expect(compare(201, "gte", "200")).toBe(true);
    expect(compare(199, "gte", "200")).toBe(false);
    expect(compare(200, "lte", "200")).toBe(true);
    expect(compare(199, "lte", "200")).toBe(true);
    expect(compare(201, "lte", "200")).toBe(false);
  });
  it("type_match", () => {
    expect(compare(200, "type_match", "int")).toBe(true);
    expect(compare(2.5, "type_match", "float")).toBe(true);
    expect(compare("abc", "type_match", "str")).toBe(true);
    expect(compare("abc", "type_match", "string")).toBe(true); // 别名归一化
    expect(compare([1, 2], "type_match", "list")).toBe(true);
    expect(compare({ a: 1 }, "type_match", "dict")).toBe(true);
    expect(compare(true, "type_match", "bool")).toBe(true);
    expect(compare(true, "type_match", "boolean")).toBe(true); // 别名归一化
    expect(compare(null, "type_match", "None")).toBe(true);
    expect(compare(null, "type_match", "NoneType")).toBe(true); // 别名归一化
    expect(compare("abc", "type_match", "int")).toBe(false);
  });
  it("regex_match", () => {
    expect(compare("order-123", "regex_match", "order-\\d+")).toBe(true);
    expect(compare("order-abc", "regex_match", "order-\\d+")).toBe(false);
    expect(compare("x", "regex_match", "(a+)+$")).toBe(false);
  });
  it("startswith / endswith", () => {
    expect(compare("hello world", "startswith", "hello")).toBe(true);
    expect(compare("hello world", "startswith", "world")).toBe(false);
    expect(compare("hello world", "endswith", "world")).toBe(true);
    expect(compare("hello world", "endswith", "hello")).toBe(false);
  });
  it("str_eq 宽松字符串比较（对齐 httprunner string_equals）", () => {
    expect(compare("abc", "str_eq", "abc")).toBe(true);
    expect(compare(200, "str_eq", "200")).toBe(true);
    expect(compare(200, "str_eq", 200 as any)).toBe(true); // 宽松：str(200)==str(200)
    expect(compare("200", "str_eq", 200 as any)).toBe(true); // 宽松：str("200")==str(200)
    expect(compare("abc", "str_eq", "abd")).toBe(false);
  });
  it("length_equal / length_greater_than / length_less_than", () => {
    expect(compare("hello", "length_equal", "5")).toBe(true);
    expect(compare("hello", "length_greater_than", "3")).toBe(true);
    expect(compare("hello", "length_less_than", "10")).toBe(true);
    expect(compare([1, 2, 3], "length_equal", "3")).toBe(true);
    expect(compare({ a: 1, b: 2 }, "length_equal", "2")).toBe(true);
    expect(compare("ab", "length_greater_than", "5")).toBe(false);
  });
  it("length_greater_or_equals / length_less_or_equals", () => {
    expect(compare("hello", "length_greater_or_equals", "5")).toBe(true);
    expect(compare("hello", "length_less_or_equals", "5")).toBe(true);
    expect(compare("hello", "length_greater_or_equals", "6")).toBe(false);
    expect(compare("hello", "length_less_or_equals", "4")).toBe(false);
  });
});

describe("typeName / lengthOf", () => {
  it("typeName 语义与 httprunner 对齐（Python 内置名）", () => {
    expect(typeName(200)).toBe("int");
    expect(typeName(2.5)).toBe("float");
    expect(typeName("x")).toBe("str");
    expect(typeName([1])).toBe("list");
    expect(typeName({})).toBe("dict");
    expect(typeName(true)).toBe("bool");
    expect(typeName(null)).toBe("None");
  });
  it("lengthOf 支持字符串/数组/对象", () => {
    expect(lengthOf("hello")).toBe(5);
    expect(lengthOf([1, 2])).toBe(2);
    expect(lengthOf({ a: 1, b: 2 })).toBe(2);
    expect(lengthOf(123)).toBe(0);
  });
});
