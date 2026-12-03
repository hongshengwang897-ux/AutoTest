/**
 * 临时校验脚本：验证 AI 功能用例生成逻辑（绕开 vite 在沙箱下 spawn 失败的问题）。
 * 用法：node --experimental-strip-types scripts/verify-functional-case-gen.mjs
 */
import {
  buildFunctionalCasePrompt,
  normalizeFunctionalCases,
  parseModelJson,
} from "../src/routes/ai-orchestrator.ts";

let failed = 0;
const assert = (cond, msg) => {
  if (cond) { console.log("ok   - " + msg); }
  else { console.error("FAIL - " + msg); failed++; }
};

assert(buildFunctionalCasePrompt("用户登录功能", { count: 5 }).includes("用户登录功能"), "prompt 含需求描述");
assert(buildFunctionalCasePrompt("用户登录功能", { count: 5 }).includes("生成数量：5"), "prompt 含生成数量");
assert(buildFunctionalCasePrompt("x", { count: 999 }).includes("生成数量：20"), "count 上限 20");
assert(buildFunctionalCasePrompt("x", { count: 0 }).includes("生成数量：1"), "count 下限 1");
assert(buildFunctionalCasePrompt("x", {}, "覆盖异常密码").includes("用户补充要求：覆盖异常密码"), "prompt 含补充要求");
assert(buildFunctionalCasePrompt("x").includes("只输出 JSON"), "prompt 要求只输出 JSON");

const o1 = normalizeFunctionalCases({ testcases: [{ name: "登录成功", steps: [{ description: "输入账号", expectedResult: "显示" }] }] });
assert(o1.length === 1 && o1[0].level === "P2" && o1[0].testType === "functional", "归一化补齐默认字段");
assert(o1[0].steps[0].expectedResult === "显示", "保留预期结果");

assert(normalizeFunctionalCases([{ name: "A", steps: [{ description: "d" }] }]).length === 1, "接受裸数组");

const o3 = normalizeFunctionalCases({ testcases: [{ name: "A", steps: [{ step: "步骤", expected: "结果" }] }] });
assert(o3[0].steps[0].description === "步骤" && o3[0].steps[0].expectedResult === "结果", "步骤字段别名兼容");

assert(normalizeFunctionalCases({ testcases: [{ name: "  ", steps: [{ description: "x" }] }] }).length === 0, "丢弃无名用例");
assert(normalizeFunctionalCases({ testcases: [{ name: "A", steps: [] }] }).length === 0, "丢弃无步骤用例");
assert(normalizeFunctionalCases({ testcases: [{ name: "A", steps: [{ description: "", expectedResult: "" }] }] }).length === 0, "丢弃空步骤");

const raw = { testcases: [1, 2, 3, 4].map((i) => ({ name: "用例" + i, steps: [{ description: "d" }] })) };
assert(normalizeFunctionalCases(raw, { count: 2 }).length === 2, "按 count 截断");

assert(normalizeFunctionalCases(null).length === 0, "null 返回空");
assert(normalizeFunctionalCases({}).length === 0, "空对象返回空");
assert(normalizeFunctionalCases("x").length === 0, "字符串返回空");

const o4 = normalizeFunctionalCases({ testcases: [{ name: "A", level: "P0", testType: "security", steps: [{ description: "d" }] }] });
assert(o4[0].level === "P0" && o4[0].testType === "security", "保留模型给出的等级/类型");

const parsed = parseModelJson("```json\n{\"testcases\":[{\"name\":\"A\",\"steps\":[{\"description\":\"d\",\"expectedResult\":\"e\"}]}]}\n```");
assert(parsed !== null && normalizeFunctionalCases(parsed).length === 1, "markdown 代码块解析并归一化");

console.log(failed === 0 ? "\n全部通过" : `\n${failed} 项失败`);
process.exit(failed === 0 ? 0 : 1);
