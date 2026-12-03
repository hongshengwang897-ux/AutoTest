/**
 * APP 自动化 runner 纯函数校验脚本（绕开 vite 在沙箱下 spawn 失败的问题）。
 * 依赖已编译产物 dist（node src 无法直接 strip-types 解析 .js 后缀的 ESM import）。
 * 用法：npm run build && node scripts/verify-app-runner.mjs
 */
import {
  isValidAction, isValidStrategy, validateStep, validateSteps, normalizeStrategy, APP_ACTIONS, LOCATOR_STRATEGIES,
} from "../dist/routes/autotest-app-runner.js";

let failed = 0;
const assert = (cond, msg) => {
  if (cond) console.log("ok   - " + msg);
  else { console.error("FAIL - " + msg); failed++; }
};

// 动作合法性
assert(isValidAction("click"), "click 是合法动作");
assert(isValidAction("input"), "input 是合法动作");
assert(!isValidAction("fly"), "fly 不是合法动作");
assert(APP_ACTIONS.length === 9, "共 9 种动作");

// 定位策略合法性
assert(isValidStrategy("xpath"), "xpath 是合法策略");
assert(isValidStrategy(""), "空策略视为未设置（合法）");
assert(!isValidStrategy("magic"), "magic 不是合法策略");
assert(LOCATOR_STRATEGIES.length === 7, "共 7 种定位策略");

// 归一化别名
assert(normalizeStrategy("accessibilityId") === "accessibility id", "accessibilityId → accessibility id");
assert(normalizeStrategy("className") === "class name", "className → class name");
assert(normalizeStrategy("uiautomator") === "android uiautomator", "uiautomator → android uiautomator");
assert(normalizeStrategy("xpath") === "xpath", "已是规范名则不变");

// 步骤校验
assert(validateStep({ action: "click", locatorStrategy: "xpath", locatorValue: "", text: "", timeout: 10, description: "", expectedResult: "" }).length === 1,
  "click 缺定位表达式报错");
assert(validateStep({ action: "click", locatorStrategy: "xpath", locatorValue: "#btn", text: "", timeout: 10, description: "", expectedResult: "" }).length === 0,
  "click 定位齐全则通过");
assert(validateStep({ action: "input", locatorStrategy: "id", locatorValue: "u", text: "", timeout: 10, description: "", expectedResult: "" }).length === 1,
  "input 缺输入文本报错");
assert(validateStep({ action: "input", locatorStrategy: "id", locatorValue: "u", text: "hi", timeout: 10, description: "", expectedResult: "" }).length === 0,
  "input 齐全则通过");
assert(validateStep({ action: "wait", locatorStrategy: "", locatorValue: "", text: "", timeout: 3, description: "", expectedResult: "" }).length === 0,
  "wait 不需要定位与文本");
assert(validateStep({ action: "", locatorStrategy: "", locatorValue: "", text: "", timeout: 10, description: "", expectedResult: "" }).length === 1,
  "空动作报错");
assert(validateStep({ action: "fly", locatorStrategy: "", locatorValue: "", text: "", timeout: 10, description: "", expectedResult: "" }).length === 1,
  "非法动作报错");
assert(validateStep({ action: "click", locatorStrategy: "magic", locatorValue: "#x", text: "", timeout: 10, description: "", expectedResult: "" }).length === 1,
  "非法定位策略报错");
assert(validateStep({ action: "click", locatorStrategy: "xpath", locatorValue: "#x", text: "", timeout: -1, description: "", expectedResult: "" }).length === 1,
  "负数超时报错");

// 整条用例校验：返回出错步骤下标
const errors = validateSteps([
  { action: "launch_app", locatorStrategy: "", locatorValue: "", text: "", timeout: 10, description: "", expectedResult: "" },
  { action: "click", locatorStrategy: "xpath", locatorValue: "", text: "", timeout: 10, description: "", expectedResult: "" },
  { action: "click", locatorStrategy: "xpath", locatorValue: "#ok", text: "", timeout: 10, description: "", expectedResult: "" },
]);
assert(errors.length === 1 && errors[0].stepIndex === 1, "校验定位到出错步骤下标");

console.log(failed === 0 ? "\n全部通过" : `\n${failed} 项失败`);
process.exit(failed === 0 ? 0 : 1);
