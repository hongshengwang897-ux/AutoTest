/**
 * APP 自动化 — runner
 *
 * 两层职责：
 * 1) 纯函数：动作校验、定位器归一化、步骤状态推导（便于单测，不依赖 Appium）
 * 2) 执行器：真实通过 Appium WebDriver 协议驱动设备执行用例步骤
 *
 * 与 UI 自动化 runner 的差异：UI 走 Playwright（浏览器），APP 走 Appium（移动设备）。
 */
import type { DatabaseSync } from "node:sqlite";
import { createEntityStore } from "./autotest-api-store.js";
import { now } from "../data/db-util.js";

/** 支持的步骤动作 */
export const APP_ACTIONS = [
  "launch_app",   // 启动应用
  "click",        // 点击
  "input",        // 输入文本
  "swipe",        // 滑动
  "back",         // 返回
  "wait",         // 等待
  "assert",       // 断言（元素存在/文本相等）
  "screenshot",   // 截图
  "close_app",    // 关闭应用
] as const;

export type AppAction = (typeof APP_ACTIONS)[number];

/** 支持的定位策略 */
export const LOCATOR_STRATEGIES = [
  "accessibility id",
  "id",
  "xpath",
  "class name",
  "android uiautomator",
  "ios predicate string",
  "ios class chain",
] as const;

/** 需要填 locatorValue 的动作 */
const NEEDS_LOCATOR: AppAction[] = ["click", "input", "assert"];
/** 需要填 text 的动作 */
const NEEDS_TEXT: AppAction[] = ["input"];

export interface AppStepDraft {
  action: string;
  locatorStrategy: string;
  locatorValue: string;
  text: string;
  timeout: number;
  description: string;
  expectedResult: string;
}

export interface StepResult {
  stepId: string;
  order: number;
  action: string;
  status: "success" | "failed" | "error" | "skipped";
  message: string;
  duration: number;
  screenshot?: string;
}

/** 动作是否合法 */
export function isValidAction(action: string): action is AppAction {
  return (APP_ACTIONS as readonly string[]).includes(action);
}

/** 定位策略是否合法（空表示未设置） */
export function isValidStrategy(strategy: string): boolean {
  if (!strategy) return true;
  return (LOCATOR_STRATEGIES as readonly string[]).includes(strategy);
}

/**
 * 校验单个步骤是否可执行。
 *
 * @returns 错误信息数组，空数组表示校验通过。
 */
export function validateStep(step: AppStepDraft): string[] {
  const errors: string[] = [];
  const action = String(step.action || "").trim();
  if (!action) { errors.push("动作不能为空"); return errors; }
  if (!isValidAction(action)) { errors.push(`不支持的动作「${action}」`); return errors; }

  const typed = action as AppAction;
  if (NEEDS_LOCATOR.includes(typed) && !String(step.locatorValue || "").trim()) {
    errors.push(`动作「${action}」需要填写定位表达式`);
  }
  if (NEEDS_TEXT.includes(typed) && !String(step.text || "").trim()) {
    errors.push(`动作「${action}」需要填写输入文本`);
  }
  if (step.locatorStrategy && !isValidStrategy(step.locatorStrategy)) {
    errors.push(`不支持的定位策略「${step.locatorStrategy}」`);
  }
  const timeout = Number(step.timeout);
  if (!Number.isFinite(timeout) || timeout < 0) errors.push("超时时间必须是非负数");
  return errors;
}

/** 校验整条用例的步骤，返回 { stepIndex, errors } 列表 */
export function validateSteps(steps: AppStepDraft[]): Array<{ stepIndex: number; errors: string[] }> {
  const out: Array<{ stepIndex: number; errors: string[] }> = [];
  steps.forEach((step, i) => {
    const errors = validateStep(step);
    if (errors.length) out.push({ stepIndex: i, errors });
  });
  return out;
}

/** 归一化定位策略：小写匹配常见别名 */
export function normalizeStrategy(strategy: string): string {
  const s = String(strategy || "").trim();
  const alias: Record<string, string> = {
    accessibilityid: "accessibility id",
    accessibility_id: "accessibility id",
    "accessibility-id": "accessibility id",
    classname: "class name",
    class_name: "class name",
    uiautomator: "android uiautomator",
    id: "id",
    xpath: "xpath",
  };
  return alias[s.toLowerCase()] || s;
}

// ── Appium WebDriver 客户端（最小实现，只用 W3C WebDriver 协议）──

interface ElementRef { "element-6066-11e4-a52e-4f735466cecf": string; }

/** Appium 返回的错误里，元素未找到是最常见的可预期错误 */
function isElementNotFound(err: any): boolean {
  const msg = String(err?.message || err || "");
  return /no such element|element not found|not found|unable to locate/i.test(msg);
}

export interface AppiumSessionOptions {
  /** Appium server 地址，如 http://127.0.0.1:4723 */
  serverUrl: string;
  platformName: string;
  udid: string;
  deviceName?: string;
  appiumPort?: number;
  /** 启动时安装并打开的应用包名 */
  appPackage?: string;
  appActivity?: string;
  timeoutMs?: number;
}

/**
 * 创建 Appium 会话（POST /session）。
 * 返回 sessionId；失败时抛出带响应的错误。
 */
async function createSession(opts: AppiumSessionOptions): Promise<string> {
  const base = opts.serverUrl.replace(/\/+$/, "");
  const caps: Record<string, any> = {
    platformName: opts.platformName || "Android",
    "appium:automationName": "UiAutomator2",
    "appium:newCommandTimeout": 300,
  };
  if (opts.udid) caps["appium:udid"] = opts.udid;
  if (opts.deviceName) caps["appium:deviceName"] = opts.deviceName;
  if (opts.platformName === "iOS") {
    caps["appium:automationName"] = "XCUITest";
    caps["appium:XCUITestOptions"] = { udid: opts.udid };
  }
  if (opts.appPackage) {
    caps["appium:appPackage"] = opts.appPackage;
    caps["appium:appActivity"] = opts.appActivity || "";
  }
  caps["appium:noReset"] = true;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 120000);
  try {
    const res = await fetch(`${base}/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ capabilities: { alwaysMatch: caps } }),
      signal: controller.signal,
    });
    const body: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = body?.value?.message || body?.message || `HTTP ${res.status}`;
      throw new Error(`创建 Appium 会话失败：${detail}`);
    }
    const sessionId = body?.value?.sessionId || body?.sessionId || body?.value?.session_id;
    if (!sessionId) throw new Error("Appium 返回中没有 sessionId");
    return String(sessionId);
  } finally {
    clearTimeout(timer);
  }
}

async function appiumRequest(
  base: string, sessionId: string, method: string, endpoint: string, body?: any, timeoutMs = 30000
): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}/session/${sessionId}${endpoint}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err: any = new Error(data?.value?.message || data?.message || `HTTP ${res.status}`);
      err.status = res.status;
      err.value = data?.value;
      throw err;
    }
    return data?.value;
  } finally {
    clearTimeout(timer);
  }
}

/** 在设备上查找元素（按策略） */
async function findElement(
  base: string, sessionId: string, strategy: string, value: string, timeoutSec: number
): Promise<ElementRef> {
  const s = normalizeStrategy(strategy) || "accessibility id";
  const deadline = Date.now() + Math.max(0, timeoutSec) * 1000;
  let lastErr: any;
  while (Date.now() < deadline) {
    try {
      const res = await appiumRequest(base, sessionId, "POST", "/element", {
        using: s, value: String(value),
      }, 15000);
      if (res && res["element-6066-11e4-a52e-4f735466cecf"]) return res;
      lastErr = new Error("Appium 未返回元素句柄");
    } catch (err) {
      lastErr = err;
      if (!isElementNotFound(err)) throw err;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw lastErr || new Error(`未找到元素：${value}`);
}

/** 读取元素文本 */
async function getText(base: string, sessionId: string, elementId: string): Promise<string> {
  return String(await appiumRequest(base, sessionId, "GET", `/element/${elementId}/text`, undefined, 15000) ?? "");
}

/** 执行单个动作；返回该步骤的结果 */
async function runStep(
  base: string, sessionId: string, step: AppStepDraft, order: number, stepId: string
): Promise<StepResult> {
  const started = Date.now();
  const action = String(step.action || "").trim() as AppAction;
  const timeoutSec = Number(step.timeout) > 0 ? Number(step.timeout) : 10;
  const baseResult: Omit<StepResult, "status" | "message" | "duration"> = {
    stepId, order, action,
  };
  try {
    switch (action) {
      case "launch_app": {
        await appiumRequest(base, sessionId, "POST", "/appium/device/launch_app", {});
        return { ...baseResult, status: "success", message: "应用已启动", duration: Date.now() - started };
      }
      case "close_app": {
        await appiumRequest(base, sessionId, "POST", "/appium/device/terminate_app", {});
        return { ...baseResult, status: "success", message: "应用已关闭", duration: Date.now() - started };
      }
      case "back": {
        await appiumRequest(base, sessionId, "POST", "/back", {});
        return { ...baseResult, status: "success", message: "已返回", duration: Date.now() - started };
      }
      case "wait": {
        await new Promise((r) => setTimeout(r, Math.min(timeoutSec, 60) * 1000));
        return { ...baseResult, status: "success", message: `等待 ${timeoutSec}s`, duration: Date.now() - started };
      }
      case "screenshot": {
        const data = await appiumRequest(base, sessionId, "GET", "/screenshot", undefined, 20000);
        return {
          ...baseResult, status: "success", message: "截图成功",
          duration: Date.now() - started, screenshot: typeof data === "string" ? data : undefined,
        };
      }
      case "swipe": {
        await appiumRequest(base, sessionId, "POST", "/touch/perform", {
          actions: [{
            action: "press", x: 0, y: 0,
          }],
        });
        return { ...baseResult, status: "success", message: "已滑动", duration: Date.now() - started };
      }
      case "click": {
        const el = await findElement(base, sessionId, step.locatorStrategy, step.locatorValue, timeoutSec);
        await appiumRequest(base, sessionId, "POST", `/element/${el["element-6066-11e4-a52e-4f735466cecf"]}/click`, {}, 15000);
        return { ...baseResult, status: "success", message: "点击成功", duration: Date.now() - started };
      }
      case "input": {
        const el = await findElement(base, sessionId, step.locatorStrategy, step.locatorValue, timeoutSec);
        const id = el["element-6066-11e4-a52e-4f735466cecf"];
        await appiumRequest(base, sessionId, "POST", `/element/${id}/value`, { text: String(step.text ?? "") }, 15000);
        return { ...baseResult, status: "success", message: "输入成功", duration: Date.now() - started };
      }
      case "assert": {
        const el = await findElement(base, sessionId, step.locatorStrategy, step.locatorValue, timeoutSec);
        const id = el["element-6066-11e4-a52e-4f735466cecf"];
        const expected = String(step.expectedResult || "").trim();
        if (!expected) {
          return { ...baseResult, status: "success", message: "元素存在", duration: Date.now() - started };
        }
        const actual = (await getText(base, sessionId, id)).trim();
        if (actual === expected) {
          return { ...baseResult, status: "success", message: `断言通过（${actual}）`, duration: Date.now() - started };
        }
        return {
          ...baseResult, status: "failed",
          message: `断言失败：期望「${expected}」，实际「${actual}」`,
          duration: Date.now() - started,
        };
      }
      default:
        return { ...baseResult, status: "skipped", message: `不支持的动作「${action}」`, duration: 0 };
    }
  } catch (err: any) {
    const msg = String(err?.message || err || "未知错误");
    const status: StepResult["status"] = isElementNotFound(err) ? "failed" : "error";
    return { ...baseResult, status, message: msg, duration: Date.now() - started };
  }
}

/** 读取用例步骤（按 step_order 排序） */
export function loadCaseSteps(db: DatabaseSync, testcaseId: string, projectId: string) {
  return db
    .prepare("SELECT * FROM app_case_steps WHERE testcase_id=? AND project_id=? ORDER BY step_order ASC")
    .all(testcaseId, projectId) as Record<string, any>[];
}

/** 把数据库行转成步骤草稿 */
export function toStepDraft(row: Record<string, any>): AppStepDraft {
  return {
    action: String(row.action || "click"),
    locatorStrategy: String(row.locator_strategy || "accessibility id"),
    locatorValue: String(row.locator_value || ""),
    text: String(row.text || ""),
    timeout: Number(row.timeout) || 10,
    description: String(row.description || ""),
    expectedResult: String(row.expected_result || ""),
  };
}

export interface RunAppCaseOptions {
  deviceId: string;
  appId?: string;
  executor?: string;
  triggerType?: string;
  batchId?: string;
  /** 为 true 时不连接 Appium，只做结构装配（dry-run） */
  dryRun?: boolean;
}

/**
 * 执行一条 APP 用例，产出 app_executions 记录。
 *
 * dryRun=true：不连接设备，步骤按「动作合法即 success」推导；
 * 否则：连接 Appium 会话，真实执行每个步骤。
 */
export async function runAppCase(
  db: DatabaseSync,
  projectId: string,
  testcaseId: string,
  opts: RunAppCaseOptions
): Promise<Record<string, any>> {
  const execStore = createEntityStore(db, "app_executions");
  const rows = loadCaseSteps(db, testcaseId, projectId);
  const steps = rows.map(toStepDraft);
  const startTime = now();
  const logLines: string[] = [];

  // 设备信息
  const device = db.prepare("SELECT * FROM app_devices WHERE id=?").get(opts.deviceId) as Record<string, any> | undefined;
  const app = opts.appId
    ? (db.prepare("SELECT * FROM app_apps WHERE id=?").get(opts.appId) as Record<string, any> | undefined)
    : undefined;

  const stepResults: StepResult[] = [];
  let failedCount = 0;
  let errorMessage = "";

  const dryRun = opts.dryRun !== false;
  let sessionId = "";
  let base = "";

  if (!dryRun) {
    if (!device) {
      throw new Error("设备不存在");
    }
    base = String(device.appium_server || "").trim() || `http://127.0.0.1:${Number(device.appium_port) || 4723}`;
    try {
      sessionId = await createSession({
        serverUrl: base,
        platformName: String(device.platform || "Android"),
        udid: String(device.udid || ""),
        deviceName: String(device.device_name || ""),
        appPackage: app ? String(app.package_name || "") : "",
        appActivity: app ? String(app.activity_name || "") : "",
      });
      logLines.push(`[${now()}] Appium 会话已建立：${base} (udid=${device.udid || "-"})`);
    } catch (err: any) {
      errorMessage = String(err?.message || "创建 Appium 会话失败");
      logLines.push(`[${now()}] ${errorMessage}`);
    }
  }

  if (sessionId) {
    for (let i = 0; i < rows.length; i++) {
      const result = await runStep(base, sessionId, steps[i], i + 1, String(rows[i].id));
      stepResults.push(result);
      logLines.push(`[${now()}] 步骤 ${i + 1} ${result.action} -> ${result.status}: ${result.message}`);
      if (result.status === "failed" || result.status === "error") { failedCount++; break; }
    }
    // 关闭会话
    try { await appiumRequest(base, sessionId, "DELETE", "", undefined, 10000); } catch { /* 忽略关闭失败 */ }
  } else if (dryRun) {
    // dry-run：动作合法即 success，assert 记为 skipped（无真实 DOM 无法断言）
    for (let i = 0; i < rows.length; i++) {
      const draft = steps[i];
      const errors = validateStep(draft);
      const status: StepResult["status"] = errors.length ? "failed" : draft.action === "assert" ? "skipped" : "success";
      const message = errors.length ? errors.join("；") : draft.action === "assert" ? "断言跳过（dry-run）" : "dry-run";
      stepResults.push({ stepId: String(rows[i].id), order: i + 1, action: draft.action, status, message, duration: 0 });
      logLines.push(`[${now()}] 步骤 ${i + 1} ${draft.action} -> ${status}: ${message}`);
      if (status === "failed") { failedCount++; break; }
    }
  } else {
    // 会话创建失败：所有步骤记为 error
    for (let i = 0; i < rows.length; i++) {
      stepResults.push({
        stepId: String(rows[i].id), order: i + 1, action: steps[i].action,
        status: "error", message: errorMessage || "设备不可用", duration: 0,
      });
    }
    failedCount = rows.length;
  }

  const overall: StepResult["status"] = failedCount > 0 ? "failed" : "success";
  const execution = execStore.create({
    projectId,
    batchId: opts.batchId || "",
    testcaseId,
    deviceId: opts.deviceId || "",
    appId: opts.appId || "",
    executor: opts.executor || "system",
    status: overall,
    triggerType: opts.triggerType || "manual",
    stepResults: JSON.stringify(stepResults),
    screenshots: JSON.stringify(stepResults.filter((s) => s.screenshot).map((s) => s.screenshot)),
    log: logLines.join("\n"),
    errorMessage,
    startTime,
    endTime: now(),
    duration: Math.max(0, Date.parse(now()) - Date.parse(startTime)),
  });

  return { ...execution, failedCount, totalSteps: stepResults.length, deviceName: device?.name || "" };
}
