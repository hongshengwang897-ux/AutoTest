import { describe, it, expect } from "vitest";
import {
  buildFunctionalCasePrompt,
  normalizeFunctionalCases,
  parseModelJson,
} from "../routes/ai-orchestrator.js";

describe("buildFunctionalCasePrompt", () => {
  it("包含需求描述与生成数量", () => {
    const prompt = buildFunctionalCasePrompt("用户登录功能", { count: 5 });
    expect(prompt).toContain("用户登录功能");
    expect(prompt).toContain("生成数量：5");
  });

  it("夹带用户补充要求", () => {
    const prompt = buildFunctionalCasePrompt("登录", {}, "覆盖异常密码");
    expect(prompt).toContain("用户补充要求：覆盖异常密码");
  });

  it("数量被限制在 1..20", () => {
    expect(buildFunctionalCasePrompt("x", { count: 0 })).toContain("生成数量：1");
    expect(buildFunctionalCasePrompt("x", { count: 999 })).toContain("生成数量：20");
  });

  it("要求只输出 JSON", () => {
    expect(buildFunctionalCasePrompt("x")).toContain("只输出 JSON");
  });
});

describe("normalizeFunctionalCases", () => {
  it("解析 testcases 数组并补齐默认字段", () => {
    const out = normalizeFunctionalCases({
      testcases: [{ name: "登录成功", steps: [{ description: "输入账号", expectedResult: "输入框显示" }] }],
    });
    expect(out).toHaveLength(1);
    expect(out[0].name).toBe("登录成功");
    expect(out[0].level).toBe("P2");
    expect(out[0].testType).toBe("functional");
    expect(out[0].steps[0].description).toBe("输入账号");
  });

  it("接受裸数组", () => {
    const out = normalizeFunctionalCases([{ name: "A", steps: [{ description: "d" }] }]);
    expect(out).toHaveLength(1);
  });

  it("兼容步骤字段别名 step/expected", () => {
    const out = normalizeFunctionalCases({ testcases: [{ name: "A", steps: [{ step: "步骤", expected: "结果" }] }] });
    expect(out[0].steps[0]).toEqual({ description: "步骤", expectedResult: "结果" });
  });

  it("丢弃没有名称的用例", () => {
    const out = normalizeFunctionalCases({ testcases: [{ name: "  ", steps: [{ description: "x" }] }] });
    expect(out).toHaveLength(0);
  });

  it("丢弃没有有效步骤的用例", () => {
    const out = normalizeFunctionalCases({ testcases: [{ name: "A", steps: [] }] });
    expect(out).toHaveLength(0);
  });

  it("丢弃既无描述也无预期的步骤", () => {
    const out = normalizeFunctionalCases({ testcases: [{ name: "A", steps: [{ description: "", expectedResult: "" }] }] });
    expect(out).toHaveLength(0);
  });

  it("按 count 截断", () => {
    const raw = { testcases: [1, 2, 3, 4].map((i) => ({ name: `用例${i}`, steps: [{ description: "d" }] })) };
    expect(normalizeFunctionalCases(raw, { count: 2 })).toHaveLength(2);
  });

  it("非法输入返回空数组", () => {
    expect(normalizeFunctionalCases(null)).toEqual([]);
    expect(normalizeFunctionalCases({})).toEqual([]);
    expect(normalizeFunctionalCases("x")).toEqual([]);
  });

  it("保留模型给出的 level/testType", () => {
    const out = normalizeFunctionalCases({
      testcases: [{ name: "A", level: "P0", testType: "security", steps: [{ description: "d" }] }],
    });
    expect(out[0].level).toBe("P0");
    expect(out[0].testType).toBe("security");
  });
});

describe("parseModelJson 与功能用例联动", () => {
  it("从 markdown 代码块中提取并归一化", () => {
    const raw = '```json\n{"testcases":[{"name":"A","steps":[{"description":"d","expectedResult":"e"}]}]}\n```';
    const parsed = parseModelJson(raw);
    expect(parsed).not.toBeNull();
    expect(normalizeFunctionalCases(parsed)).toHaveLength(1);
  });
});
