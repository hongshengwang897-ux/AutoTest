import { describe, it, expect } from "vitest";
import { resolveEnvVariables, detectEnvCycle, typedValue } from "../routes/wharttest-env-resolve.js";

describe("env inheritance", () => {
  const envs = [
    { id: "base", name: "base", parentId: "", variables: [{ name: "HOST", value: "https://base", type: "string" }, { name: "TOKEN", value: "t1", type: "string" }] },
    { id: "dev", name: "dev", parentId: "base", variables: [{ name: "HOST", value: "https://dev", type: "string" }, { name: "PORT", value: "8080", type: "integer" }] },
  ];

  it("merges parent chain with child overriding", () => {
    const vars = resolveEnvVariables("dev", envs as any);
    expect(vars.HOST).toBe("https://dev");
    expect(vars.TOKEN).toBe("t1");
    expect(vars.PORT).toBe(8080); // integer 类型应转换为数字
  });

  it("detects cycles", () => {
    const cyclic = [{ id: "a", parentId: "b" }, { id: "b", parentId: "a" }];
    expect(detectEnvCycle("a", cyclic as any)).toBe(true);
    expect(detectEnvCycle("dev", envs as any)).toBe(false);
  });

  it("casts typed values", () => {
    expect(typedValue("8080", "integer")).toBe(8080);
    expect(typedValue("true", "boolean")).toBe(true);
    expect(typedValue('{"a":1}', "json")).toEqual({ a: 1 });
    expect(typedValue("x", "string")).toBe("x");
  });
});
