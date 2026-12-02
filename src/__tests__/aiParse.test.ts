// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { extractJsonBlock } from "../pages/ai/parse";

describe("extractJsonBlock", () => {
  it("extracts a fenced json code block", () => {
    const text = '说明\n```json\n{"name":"登录","priority":"P2"}\n```\n结束';
    expect(extractJsonBlock(text)).toEqual({ name: "登录", priority: "P2" });
  });

  it("extracts a bare balanced object", () => {
    const text = '结果: {"name":"x","steps":[{"name":"s"}]} 完成';
    expect(extractJsonBlock(text)).toEqual({ name: "x", steps: [{ name: "s" }] });
  });

  it("returns null for invalid or empty input", () => {
    expect(extractJsonBlock("没有 JSON")).toBeNull();
    expect(extractJsonBlock('{"name":')).toBeNull();
    expect(extractJsonBlock("")).toBeNull();
  });
});
