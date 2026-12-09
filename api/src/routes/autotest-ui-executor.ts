/**
 * AutoTest UI 自动化 — 真实浏览器执行器（Playwright）
 *
 * 对齐 WHartTest executor.py 的行为契约：
 * - 9 种定位策略 + 备用定位降级（主 5s / 备用 2s）
 * - 多层 iframe（>>> / >> 逐层 frame_locator）
 * - 页面级 / 元素级 / 断言三类操作（goto/wait/click/fill/assert_* 等）
 * - 登录态注入（ui_auth_states → storageState）、失败截图、步骤 Trace、失败重试
 * - SQL 步骤暂以 skipped 处理（平台元数据用 SQLite，不连外部 MySQL）
 * - 自定义代码步骤以 JS 沙箱执行（本地 Node 技术栈的等价实现；WHartTest 为 Python）
 *
 * 执行模型：POST /testcases/:id/run 立即返回 executionId（status=1 执行中），
 * 浏览器执行在后台进行，完成后回写 ui_executions（status 2/3）。
 */
import type { Browser, BrowserContext, FrameLocator, Locator, Page } from "playwright";
import { chromium, firefox, webkit } from "playwright";
import type { DatabaseSync } from "node:sqlite";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createEntityStore } from "./autotest-api-store.js";
import { now } from "../data/db-util.js";
import { renderTemplate } from "../assertion-utils.js";
// FIX-C16: 批次终态推送执行告警（与 api-collection-runner 同一套通道/模板）
import { deliverExecutionAlerts } from "../alert-delivery.js";
// FIX-C18: 复用共享 SSRF 防护（IP 字面量/协议白名单/内网放行开关与录制、识别一致）
import { isPrivateTarget } from "../url-guard.js";
import {
  classifyOperation, evaluateCondition, isPageLevelAssertion,
  operationInput, operationTimeout, parseCustomVariables, parseOpeValue,
  parseWaitMs, resolveAssertionType, resolveLocatorCandidates,
  runCustomCode, splitIframePath,
  type LocatorSpec,
} from "../autotest/ui-step-mapping.js";

const SCREENSHOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "data", "ui-screenshots");
const MAIN_LOCATOR_TIMEOUT_MS = 5000;
const BACKUP_LOCATOR_TIMEOUT_MS = 2000;
const ACTION_TIMEOUT_MS = 10000;

/** 步骤执行结果（写入 ui_executions.step_results） */
export interface UiStepResult {
  stepId: string;
  name: string;
  stepType: number;
  status: "success" | "failed" | "error" | "skipped";
  message: string;
  duration: number;
  screenshot?: string;
}

/** 执行期共享上下文（步骤间传递变量与当前页面） */
interface UiRunContext {
  page: Page;
  variables: Record<string, string>;
  baseUrl: string;
  screenshots: string[];
}

/** 步骤明细 + 所属元素 + 排序（装配后的可执行单元） */
interface StepDetailPlan {
  detailId: string;
  name: string;
  stepType: number;
  opeKey: string;
  opeValue: Record<string, unknown>;
  custom: string;
  conditionValue: string;
  func: string;
  element: LocatorSpec | null;
  retryCount: number;
}

// ── 浏览器管理（按 类型:模式 缓存，跨用例复用）──

const browserCache = new Map<string, Promise<Browser>>();

export async function getUiBrowser(browserType = "chromium", headless = true): Promise<Browser> {
  const key = `${browserType}:${headless ? "headless" : "headed"}`;
  const cached = browserCache.get(key);
  if (cached) {
    const b = await cached;
    if (b.isConnected()) return b;
  }
  browserCache.delete(key);
  const launcher = browserType === "firefox" ? firefox : browserType === "webkit" ? webkit : chromium;
  const launching = launcher.launch({ headless, args: ["--no-sandbox", "--disable-setuid-sandbox"] });
  browserCache.set(key, launching);
  try {
    return await launching;
  } catch (err) {
    browserCache.delete(key);
    throw err;
  }
}

// ── 数据装配 ──

/** 环境配置 + 登录态装配结果 */
interface EnvBundle {
  envConfig: Record<string, any>;
  baseUrl: string;
  authState: Record<string, unknown> | null;
}

function loadEnvBundle(db: DatabaseSync, projectId: string, envConfigId: string, fallbackBaseUrl = ""): EnvBundle {
  if (!envConfigId) return { envConfig: {}, baseUrl: fallbackBaseUrl, authState: null };
  const envConfig = (db.prepare("SELECT * FROM ui_env_configs WHERE id=? AND project_id=?").get(envConfigId, projectId) || {}) as Record<string, any>;
  const baseUrl = String(envConfig.base_url || "");
  const authRow = db.prepare(
    "SELECT state_json FROM ui_auth_states WHERE env_config_id=? AND project_id=? AND is_active=1 ORDER BY updated_at DESC LIMIT 1",
  ).get(envConfigId, projectId) as { state_json?: string } | undefined;
  let authState: Record<string, unknown> | null = null;
  if (authRow?.state_json) {
    try {
      const parsed = JSON.parse(authRow.state_json);
      if (parsed && typeof parsed === "object") authState = parsed;
    } catch { /* 登录态损坏时按无登录态执行 */ }
  }
  return { envConfig, baseUrl, authState };
}

/** 数据库元素行 → LocatorSpec（snake_case → camelCase） */
function rowToLocatorSpec(row: Record<string, any> | undefined): LocatorSpec | null {
  if (!row) return null;
  return {
    locatorType: row.locator_type,
    locatorValue: row.locator_value,
    locatorIndex: row.locator_index ?? null,
    backup1Type: row.backup_1_type,
    backup1Value: row.backup_1_value,
    backup1Index: row.backup_1_index ?? null,
    backup2Type: row.backup_2_type,
    backup2Value: row.backup_2_value,
    backup2Index: row.backup_2_index ?? null,
    isIframe: !!row.is_iframe,
    iframeLocator: row.iframe_locator,
    waitTime: row.wait_time ?? 0,
  };
}

/** 装配用例的可执行步骤序列：用例步骤 → 页面步骤 → 步骤明细（含元素） */
export function loadCasePlan(db: DatabaseSync, projectId: string, testCaseId: string): StepDetailPlan[] {
  const caseSteps = db.prepare(
    "SELECT * FROM ui_case_step_details WHERE test_case_id=? AND project_id=? ORDER BY case_sort",
  ).all(testCaseId, projectId) as Record<string, any>[];
  const plan: StepDetailPlan[] = [];
  for (const cs of caseSteps) {
    const details = db.prepare(
      "SELECT * FROM ui_page_step_details WHERE page_step_id=? AND project_id=? ORDER BY step_sort",
    ).all(String(cs.page_step_id || ""), projectId) as Record<string, any>[];
    const retryCount = Number(cs.error_retry) || 0;
    for (const d of details) {
      const elementRow = d.element_id
        ? db.prepare("SELECT * FROM ui_elements WHERE id=? AND project_id=?").get(String(d.element_id), projectId) as Record<string, any> | undefined
        : undefined;
      const opeValue = parseOpeValue(d.ope_value);
      plan.push({
        detailId: String(d.id),
        name: String(d.description || d.ope_key || `步骤 ${d.step_sort}`),
        stepType: Number(d.step_type ?? 0),
        opeKey: String(d.ope_key || ""),
        opeValue,
        custom: String(d.custom || ""),
        conditionValue: String(d.condition_value || ""),
        func: String(d.func || ""),
        element: rowToLocatorSpec(elementRow),
        retryCount,
      });
    }
  }
  return plan;
}

// ── 定位 ──

/** 解析 iframe 容器：多层 >>> / >> 逐层进入 */
function resolveContainer(page: Page, spec: LocatorSpec | null): Page | FrameLocator {
  if (spec?.isIframe && spec.iframeLocator) {
    let frame: Page | FrameLocator = page;
    for (const sel of splitIframePath(spec.iframeLocator)) frame = frame.frameLocator(sel);
    return frame;
  }
  return page;
}

/** 单个定位候选 → Playwright Locator（9 种策略，对齐 executor.py _get_locator） */
function applyLocatorStrategy(container: Page | FrameLocator, type: string, value: string): Locator {
  switch (type) {
    case "xpath": return container.locator(`xpath=${value}`);
    case "id": return container.locator(`#${value}`);
    case "name": return container.locator(`[name="${value}"]`);
    case "text": return container.getByText(value);
    case "role": return container.getByRole(value as Parameters<typeof container.getByRole>[0]);
    case "placeholder": return container.getByPlaceholder(value);
    case "label": return container.getByLabel(value);
    case "test_id": return container.getByTestId(value);
    case "css":
    default: return container.locator(value);
  }
}

/**
 * 依次尝试主/备用定位（主 5s、备用 2s 可见即选中），对齐 executor.py L1469-1514。
 * 全部不可见时返回最后一个候选（让后续操作抛出具体错误）。
 */
async function resolveLocator(page: Page, spec: LocatorSpec | null): Promise<Locator | null> {
  const candidates = resolveLocatorCandidates(spec);
  if (!candidates.length) return null;
  const container = resolveContainer(page, spec);
  let last: Locator | null = null;
  for (let i = 0; i < candidates.length; i += 1) {
    const c = candidates[i];
    let locator = applyLocatorStrategy(container, c.type, c.value);
    if (c.index != null && c.index > 0) locator = locator.nth(c.index);
    last = locator;
    const timeout = i === 0 ? MAIN_LOCATOR_TIMEOUT_MS : BACKUP_LOCATOR_TIMEOUT_MS;
    try {
      await locator.waitFor({ state: "visible", timeout });
      return locator;
    } catch { /* 尝试下一个候选 */ }
  }
  return last;
}

// ── 操作执行 ──

/** 相对路径拼接 baseUrl；绝对 URL 原样返回 */
function resolveUrl(input: string, baseUrl: string): string {
  if (/^https?:\/\//i.test(input)) return input;
  if (!baseUrl) return input;
  return `${baseUrl.replace(/\/+$/, "")}/${input.replace(/^\/+/, "")}`;
}

// ── FIX-C18: 出站导航 / 本地文件读取安全校验（复用共享 url-guard）──

/** 工作区根目录（本文件位于 api/src/routes → 上三级） */
const WORKSPACE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

/** FIX-C18: 安全校验拒绝——步骤状态记为 error（而非 failed），且不参与重试 */
class SecurityRejectionError extends Error {}

/**
 * FIX-C18: 导航目标校验。
 * - 非 http/https（file:/data:/ftp: 等）一律拒绝：否则 page.goto("file:///C:/Windows/win.ini")
 *   可读取本机任意文件（截图落盘回显）
 * - http(s) 走共享 isPrivateTarget：拒绝内网/环回/云元数据（169.254.169.254）等目标，
 *   内网放行开关（AUTOTEST_ALLOW_PRIVATE_TARGETS / allow-private-targets 标记）与录制、识别保持一致
 */
function assertSafeNavigationUrl(target: string): void {
  if (!/^https?:\/\//i.test(target)) {
    throw new SecurityRejectionError(`仅允许 http/https 地址，已拒绝导航目标：${target.slice(0, 120)}`);
  }
  const reason = isPrivateTarget(target);
  if (reason) throw new SecurityRejectionError(`目标地址不允许：${reason}`);
}

/**
 * FIX-C18: upload 步骤文件路径校验（防止把本机任意文件塞进被测站点外传）。
 * 代码里没有现成的上传目录约定，采用「工作区 / 系统临时目录内 + 不含 ..」策略：
 * C:\Windows、/etc 等任意绝对路径一律拒绝；相对路径按工作区根解析。
 */
function assertSafeUploadPath(input: string): void {
  const raw = String(input || "").trim();
  if (!raw) throw new SecurityRejectionError("上传操作需要文件路径（opeValue.value）");
  if (raw.includes("..")) {
    throw new SecurityRejectionError("upload 仅允许 Skill/工作区内的相对路径，禁止包含 .. 的路径");
  }
  const candidate = isAbsolute(raw) ? resolve(raw) : resolve(WORKSPACE_ROOT, raw);
  const allowedRoots = [WORKSPACE_ROOT, resolve(tmpdir())];
  const allowed = allowedRoots.some((root) => {
    const rel = relative(root, candidate);
    return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
  });
  if (!allowed) {
    throw new SecurityRejectionError(`upload 仅允许 Skill/工作区内的相对路径（或系统临时目录），已拒绝：${raw}`);
  }
}

/** 失败/显式截图：保存到 api/data/ui-screenshots/，返回绝对路径 */
async function captureScreenshot(page: Page, label: string): Promise<string> {
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const safe = label.replace(/[^\w一-鿿.-]/g, "_").slice(0, 40) || "step";
  const file = join(SCREENSHOT_DIR, `${Date.now()}_${safe}.png`);
  await page.screenshot({ path: file, fullPage: true });
  return file;
}

/** 元素级操作（click/fill/select/...），返回结果消息 */
async function executeElementOperation(
  op: string, locator: Locator, input: string, timeout: number,
): Promise<string> {
  switch (op) {
    case "click": await locator.click({ timeout }); return "点击成功";
    case "dblclick": case "double_click": await locator.dblclick({ timeout }); return "双击成功";
    case "right_click": await locator.click({ button: "right", timeout }); return "右键点击成功";
    case "fill": await locator.fill(input, { timeout }); return `输入: ${input}`;
    case "type": case "input": await locator.pressSequentially(input, { timeout }); return `逐字输入: ${input}`;
    case "clear": await locator.fill("", { timeout }); return "清空输入框";
    case "check": await locator.check({ timeout }); return "勾选成功";
    case "uncheck": await locator.uncheck({ timeout }); return "取消勾选成功";
    case "select": case "select_option": await locator.selectOption(input, { timeout }); return `选择: ${input}`;
    case "hover": await locator.hover({ timeout }); return "悬停成功";
    case "focus": await locator.focus(); return "聚焦成功";
    case "press": await locator.press(input, { timeout }); return `按键: ${input}`;
    case "upload":
      if (!input) throw new Error("上传操作需要文件路径（opeValue.value）");
      // FIX-C18: 限制可上传文件路径（工作区/临时目录内），防止读取本机任意文件外传
      assertSafeUploadPath(input);
      await locator.setInputFiles(input, { timeout });
      return `上传文件: ${input}`;
    default: throw new Error(`未知元素操作: ${op}`);
  }
}

/** 切换页签：按索引或 URL/标题模糊匹配（对齐 executor.py switch_tab） */
async function switchTab(page: Page, input: string): Promise<{ page: Page; message: string }> {
  const pages = page.context().pages();
  const trimmed = input.trim();
  const idx = Number(trimmed);
  if (trimmed !== "" && Number.isInteger(idx)) {
    if (idx < 0 || idx >= pages.length) throw new Error(`切换页签失败，索引 ${idx} 越界（共 ${pages.length} 个）`);
    await pages[idx].bringToFront();
    return { page: pages[idx], message: `切换到页签索引: ${idx}` };
  }
  if (!trimmed) throw new Error("切换页签参数为空，请输入索引、URL 或页签标题");
  for (const p of pages) {
    let title = "";
    try { title = await p.title(); } catch { /* 标题获取失败不阻断匹配 */ }
    if (p.url().includes(trimmed) || title.includes(trimmed)) {
      await p.bringToFront();
      return { page: p, message: `切换到页签: ${title || p.url()}` };
    }
  }
  throw new Error(`未找到匹配「${trimmed}」的页签`);
}

/** 页面级操作（goto/wait/switch_tab/...），返回结果消息；switch_tab 会更新 ctx.page */
async function executePageOperation(ctx: UiRunContext, op: string, input: string, waitMs: number): Promise<string> {
  const page = ctx.page;
  switch (op) {
    case "goto": case "navigate": {
      const target = resolveUrl(input, ctx.baseUrl);
      // FIX-C18: 导航前校验协议与目标地址（防 file:// 本地文件读取 / 内网 SSRF）
      assertSafeNavigationUrl(target);
      await page.goto(target, { waitUntil: "domcontentloaded", timeout: 30000 });
      return `导航至 ${target}`;
    }
    case "reload": await page.reload({ timeout: 30000 }); return "刷新页面";
    case "go_back": await page.goBack({ timeout: 30000 }); return "后退";
    case "go_forward": await page.goForward({ timeout: 30000 }); return "前进";
    case "wait": await page.waitForTimeout(waitMs); return `等待 ${waitMs}ms`;
    case "wait_load": await page.waitForLoadState("load", { timeout: 30000 }); return "等待页面加载完成";
    case "wait_network": await page.waitForLoadState("networkidle", { timeout: 30000 }); return "等待网络空闲";
    case "screenshot": {
      const file = await captureScreenshot(page, input || "manual");
      ctx.screenshots.push(file);
      return `截图: ${file}`;
    }
    case "switch_tab": {
      const r = await switchTab(page, input);
      ctx.page = r.page;
      return r.message;
    }
    default: throw new Error(`未知页面操作: ${op}`);
  }
}

/** 单个断言子项：失败抛错（含期望/实际），成功返回描述 */
async function runSingleAssertion(
  assertType: string, locator: Locator | null, page: Page, input: string, timeout: number,
): Promise<string> {
  if (assertType === "url") {
    const actual = page.url();
    if (actual !== input) throw new Error(`URL 断言失败: 期望「${input}」，实际「${actual}」`);
    return `断言 URL 为 ${input}`;
  }
  if (assertType === "title") {
    const actual = await page.title();
    if (actual !== input) throw new Error(`标题断言失败: 期望「${input}」，实际「${actual}」`);
    return `断言标题为 ${input}`;
  }
  if (!locator) throw new Error(`断言 ${assertType} 需要元素定位器`);
  switch (assertType) {
    case "visible": await locator.waitFor({ state: "visible", timeout }); return "断言元素可见";
    case "hidden": await locator.waitFor({ state: "hidden", timeout }); return "断言元素隐藏";
    case "enabled":
      if (!(await locator.isEnabled({ timeout }))) throw new Error("断言失败: 元素应为可用状态");
      return "断言元素可用";
    case "disabled":
      if (await locator.isEnabled({ timeout })) throw new Error("断言失败: 元素应为禁用状态");
      return "断言元素禁用";
    case "checked":
      if (!(await locator.isChecked({ timeout }))) throw new Error("断言失败: 元素应为选中状态");
      return "断言元素选中";
    case "text": {
      const actual = (await locator.textContent({ timeout })) ?? "";
      if (actual !== input) throw new Error(`文本断言失败: 期望「${input}」，实际「${actual}」`);
      return `断言文本为 ${input}`;
    }
    case "contain_text": {
      const actual = (await locator.textContent({ timeout })) ?? "";
      if (!actual.includes(input)) throw new Error(`包含文本断言失败: 期望包含「${input}」，实际「${actual}」`);
      return `断言包含文本 ${input}`;
    }
    case "value": {
      const actual = await locator.inputValue({ timeout });
      if (actual !== input) throw new Error(`值断言失败: 期望「${input}」，实际「${actual}」`);
      return `断言值为 ${input}`;
    }
    case "count": {
      const expected = Number(input) || 0;
      const actual = await locator.count();
      if (actual !== expected) throw new Error(`数量断言失败: 期望 ${expected}，实际 ${actual}`);
      return `断言元素数量为 ${expected}`;
    }
    default: throw new Error(`未知断言类型: ${assertType}`);
  }
}

/** 断言步骤（stepType 1） */
async function executeAssertionStep(
  ctx: UiRunContext, opeKey: string, opeValue: Record<string, unknown>, spec: LocatorSpec | null,
): Promise<string> {
  const assertType = resolveAssertionType(opeKey, opeValue);
  if (!assertType) throw new Error(`无法识别的断言类型（opeKey=${opeKey}）`);
  const input = renderTemplate(operationInput(opeValue), ctx.variables);
  const timeout = operationTimeout(opeValue);
  const locator = isPageLevelAssertion(assertType) ? null : await resolveLocator(ctx.page, spec);
  return runSingleAssertion(assertType, locator, ctx.page, input, timeout);
}

/** 单个步骤明细执行（不含重试），返回结果消息 */
async function executeStepOnce(ctx: UiRunContext, plan: StepDetailPlan): Promise<string> {
  const kind = classifyOperation(plan.opeKey);
  const input = renderTemplate(operationInput(plan.opeValue), ctx.variables);
  if (kind === "page") {
    return executePageOperation(ctx, plan.opeKey, input, parseWaitMs(plan.opeValue.value ?? plan.opeValue.ms));
  }
  if (kind === "element") {
    const locator = await resolveLocator(ctx.page, plan.element);
    if (!locator) throw new Error("元素无可用定位表达式，请在元素管理中配置");
    return executeElementOperation(plan.opeKey, locator, input, operationTimeout(plan.opeValue));
  }
  if (kind === "assert") {
    return executeAssertionStep(ctx, plan.opeKey, plan.opeValue, plan.element);
  }
  throw new Error(`未知操作类型: ${plan.opeKey || "(空)"}`);
}

/** 非 0 类型步骤（SQL/变量/条件/代码），返回结果消息；SQL 后置为 skipped */
async function executeSpecialStep(ctx: UiRunContext, plan: StepDetailPlan): Promise<{ message: string; status: UiStepResult["status"] }> {
  if (plan.stepType === 2) {
    return { message: "SQL 步骤暂未启用", status: "skipped" };
  }
  if (plan.stepType === 3) {
    const vars = parseCustomVariables(plan.custom);
    Object.assign(ctx.variables, vars);
    const keys = Object.keys(vars);
    return { message: keys.length ? `设置变量: ${keys.join(", ")}` : "自定义变量为空", status: "success" };
  }
  if (plan.stepType === 4) {
    const expr = renderTemplate(plan.conditionValue, ctx.variables);
    const r = evaluateCondition(expr, ctx.variables);
    if (!r.ok) throw new Error(`条件表达式求值失败: ${r.error}`);
    return { message: `条件 ${expr} → ${r.value}`, status: "success" };
  }
  if (plan.stepType === 5) {
    const r = runCustomCode(plan.func, ctx.variables);
    if (!r.ok) throw new Error(`自定义代码执行失败: ${r.error}`);
    Object.assign(ctx.variables, r.merged);
    const keys = Object.keys(r.merged);
    return { message: keys.length ? `代码执行成功，返回变量: ${keys.join(", ")}` : "代码执行成功", status: "success" };
  }
  return { message: `未知步骤类型: ${plan.stepType}`, status: "skipped" };
}

/** 执行单个步骤明细（含 error_retry 重试），返回步骤结果 */
async function executeStepDetail(ctx: UiRunContext, plan: StepDetailPlan): Promise<UiStepResult> {
  const startedAt = Date.now();
  const base: UiStepResult = {
    stepId: plan.detailId, name: plan.name, stepType: plan.stepType,
    status: "success", message: "", duration: 0,
  };
  if (plan.stepType !== 0 && plan.stepType !== 1) {
    const special = await executeSpecialStep(ctx, plan);
    return { ...base, status: special.status, message: special.message, duration: Date.now() - startedAt };
  }
  const attempts = Math.max(plan.retryCount, 0) + 1;
  let lastError: unknown = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const message = await executeStepOnce(ctx, plan);
      return { ...base, status: "success", message, duration: Date.now() - startedAt };
    } catch (err) {
      lastError = err;
      // FIX-C18: 安全校验拒绝重试也没意义（地址/路径不会变），直接收口
      if (err instanceof SecurityRejectionError) break;
    }
  }
  const message = lastError instanceof Error ? lastError.message : String(lastError);
  // FIX-C18: 安全拒绝记为 error（与执行失败 failed 区分），错误消息即明确的中文拒绝原因
  const rejected = lastError instanceof SecurityRejectionError;
  const screenshot = rejected ? "" : await captureScreenshot(ctx.page, plan.name).catch(() => "");
  if (screenshot) ctx.screenshots.push(screenshot);
  return {
    ...base, status: rejected ? "error" : "failed", message,
    duration: Date.now() - startedAt, screenshot: screenshot || undefined,
  };
}

// ── 用例执行编排 ──

export interface UiCaseRunOptions {
  batchId?: string;
  executor?: string;
  envConfigId?: string;
  triggerType?: string;
  browserType?: string;
  headless?: boolean;
  failFast?: boolean;
  /** 批量执行并发度（同时运行的用例数），默认 1 顺序执行 */
  concurrency?: number;
  /** 无环境配置时的备用 baseUrl（AI 探索生成场景），环境配置优先 */
  baseUrl?: string;
  /** 执行完成（终态回写后）回调：用于 hybrid 模式的 AI 诊断等后处理 */
  onComplete?: (row: Record<string, any>) => void | Promise<void>;
}

/** 执行结果汇总（写回 ui_executions） */
interface UiCaseRunOutcome {
  status: number;
  stepResults: UiStepResult[];
  screenshots: string[];
  log: string;
  errorMessage: string;
  duration: number;
}

/** 执行单个用例的步骤序列（浏览器生命周期内），返回汇总 */
async function runCaseSteps(plan: StepDetailPlan[], opts: UiCaseRunOptions, env: EnvBundle): Promise<UiCaseRunOutcome> {
  const screenshots: string[] = [];
  const stepResults: UiStepResult[] = [];
  const logLines: string[] = [];
  const startedAt = Date.now();
  const browser = await getUiBrowser(opts.browserType || "chromium", opts.headless !== false);
  const contextOptions: Record<string, unknown> = { viewport: { width: 1440, height: 900 } };
  if (env.authState) contextOptions.storageState = env.authState;
  const context: BrowserContext = await browser.newContext(contextOptions as never);
  const page = await context.newPage();
  const ctx: UiRunContext = { page, variables: {}, baseUrl: env.baseUrl, screenshots };
  let status = 2;
  let errorMessage = "";
  try {
    for (const step of plan) {
      const result = await executeStepDetail(ctx, step);
      stepResults.push(result);
      logLines.push(`[${now()}] ${result.name} (type=${result.stepType}) -> ${result.status}: ${result.message}`);
      if (result.status === "failed" || result.status === "error") {
        status = 3;
        errorMessage = errorMessage || `${result.name}: ${result.message}`;
        if (opts.failFast) break;
      }
    }
  } finally {
    await context.close().catch(() => {});
  }
  return {
    status, stepResults, screenshots,
    log: logLines.join("\n"),
    errorMessage,
    duration: Date.now() - startedAt,
  };
}

/**
 * 执行用例并回写指定执行记录（status 1 → 2/3）。
 * 记录由调用方创建；此处只负责执行与结果回写。
 */
async function runAndRecord(
  db: DatabaseSync,
  execution: Record<string, any>,
  projectId: string,
  testCaseId: string,
  opts: UiCaseRunOptions,
  env: EnvBundle,
): Promise<Record<string, any>> {
  const execStore = createEntityStore(db, "ui_executions");
  const plan = loadCasePlan(db, projectId, testCaseId);
  if (!plan.length) {
    const row = buildResultRow(execution, projectId, testCaseId, opts, 2, [], [], "用例无步骤（未装配页面步骤）", 0, env);
    return execStore.update(projectId, execution.id, row) || row;
  }
  let outcome: UiCaseRunOutcome;
  try {
    outcome = await runCaseSteps(plan, opts, env);
  } catch (err) {
    outcome = {
      status: 3, stepResults: [], screenshots: [],
      log: "", errorMessage: err instanceof Error ? err.message : String(err), duration: 0,
    };
  }
  const row = buildResultRow(
    execution, projectId, testCaseId, opts, outcome.status,
    outcome.stepResults, outcome.screenshots, outcome.errorMessage, outcome.duration, env,
  );
  // 终态回写加保护：update 抛错不能逃逸（否则记录永久卡 status=1），降级记日志并回退用 row
  let updated: Record<string, any> = row;
  try {
    updated = execStore.update(projectId, execution.id, row) || row;
  } catch (persistError) {
    console.error("[UI 执行] 终态回写失败（记录可能停留执行中，已降级）:", persistError instanceof Error ? persistError.message : persistError);
  }
  if (opts.onComplete) {
    try {
      await opts.onComplete(updated);
    } catch (err) {
      // onComplete 失败不影响执行结果本身，只记日志
      console.error("[UI 执行] onComplete 回调失败:", err instanceof Error ? err.message : err);
    }
  }
  return updated;
}

/**
 * 同步执行单个 UI 用例：装配 → 浏览器执行 → 回写 ui_executions。
 * 返回执行记录行（含 stepResults 明细）。
 */
export async function executeUiCaseReal(
  db: DatabaseSync,
  projectId: string,
  testCaseId: string,
  opts: UiCaseRunOptions = {},
): Promise<Record<string, any>> {
  const env = loadEnvBundle(db, projectId, String(opts.envConfigId || ""), String(opts.baseUrl || ""));
  const execution = createRunningRecord(db, projectId, testCaseId, opts, env);
  return runAndRecord(db, execution, projectId, testCaseId, opts, env);
}

/** 汇总结果 → ui_executions 更新行（保留原 startTime） */
function buildResultRow(
  execution: Record<string, any>,
  projectId: string,
  testCaseId: string,
  opts: UiCaseRunOptions,
  status: number,
  stepResults: UiStepResult[],
  screenshots: string[],
  errorMessage: string,
  duration: number,
  env: EnvBundle,
): Record<string, any> {
  const traceSteps = stepResults.map((s) => ({ stepId: s.stepId, name: s.name, status: s.status, message: s.message, duration: s.duration }));
  return {
    id: execution.id,
    projectId,
    batchId: execution.batch_id || opts.batchId || "",
    testCaseId,
    executor: execution.executor || opts.executor || "system",
    status,
    triggerType: execution.trigger_type || opts.triggerType || "manual",
    environment: JSON.stringify({ baseUrl: env.baseUrl }),
    stepResults: JSON.stringify(stepResults),
    screenshots: JSON.stringify(screenshots),
    traceData: JSON.stringify({ steps: traceSteps }),
    log: stepResults.map((s) => `[${now()}] ${s.name} -> ${s.status}: ${s.message}`).join("\n"),
    errorMessage,
    startTime: execution.start_time || now(),
    endTime: now(),
    duration,
  };
}

/** 创建「执行中」状态的 ui_executions 记录 */
function createRunningRecord(
  db: DatabaseSync,
  projectId: string,
  testCaseId: string,
  opts: UiCaseRunOptions,
  env: EnvBundle,
): Record<string, any> {
  return createEntityStore(db, "ui_executions").create({
    projectId,
    batchId: opts.batchId || "",
    testCaseId,
    executor: opts.executor || "system",
    status: 1,
    triggerType: opts.triggerType || "manual",
    environment: JSON.stringify({ baseUrl: env.baseUrl }),
    stepResults: "[]",
    traceData: "{}",
    log: "",
    errorMessage: "",
    startTime: now(),
    endTime: "",
    duration: 0,
  });
}

/**
 * 后台执行入口：创建执行记录（status=1）后 fire-and-forget，立即返回记录。
 * 完成后回写 ui_executions；异常只记日志（与 case-execution.ts 的 safeVoid 策略一致）。
 */
export function startUiCaseExecution(
  db: DatabaseSync,
  projectId: string,
  testCaseId: string,
  opts: UiCaseRunOptions = {},
): Record<string, any> {
  const env = loadEnvBundle(db, projectId, String(opts.envConfigId || ""), String(opts.baseUrl || ""));
  const execution = createRunningRecord(db, projectId, testCaseId, opts, env);
  void runAndRecord(db, execution, projectId, testCaseId, opts, env).catch((err) => {
    console.error("[UI 执行] 用例执行失败:", err instanceof Error ? (err.stack || err.message) : err);
  });
  return execution;
}

/**
 * 批量执行：创建批次记录后按并发度后台执行，立即返回批次记录。
 * 全部用例终态后回写批次统计（status 2 全部成功 / 3 部分失败 / 4 全部失败）。
 */
export function startUiBatchExecution(
  db: DatabaseSync,
  projectId: string,
  name: string,
  caseIds: string[],
  opts: UiCaseRunOptions = {},
): Record<string, any> {
  const batchStore = createEntityStore(db, "ui_batch_executions");
  const batch = batchStore.create({
    projectId,
    name: name || "批量执行",
    totalCases: caseIds.length,
    passedCases: 0,
    failedCases: 0,
    status: 1,
    triggerType: opts.triggerType || "manual",
    startTime: now(),
    endTime: "",
    duration: 0,
  });
  void runBatchCases(db, batch, projectId, caseIds, opts).catch((err) => {
    console.error("[UI 批量执行] 批次失败:", err instanceof Error ? (err.stack || err.message) : err);
  });
  return batch;
}

/** 批量执行工作协程：从队列取用例，逐个创建记录并执行（并发度 = opts.concurrency） */
async function runBatchCases(
  db: DatabaseSync,
  batch: Record<string, any>,
  projectId: string,
  caseIds: string[],
  opts: UiCaseRunOptions,
): Promise<void> {
  const batchStore = createEntityStore(db, "ui_batch_executions");
  const startedAt = Date.now();
  const statuses: number[] = [];
  const queue = [...caseIds];
  const limit = Math.max(1, Math.min(Number(opts.concurrency) || 1, Math.max(caseIds.length, 1)));
  const worker = async (): Promise<void> => {
    while (queue.length) {
      const cid = queue.shift();
      if (!cid) break;
      const exists = db.prepare("SELECT id, env_config_id FROM ui_testcases WHERE id=? AND project_id=?").get(cid, projectId) as Record<string, any> | undefined;
      if (!exists) { statuses.push(3); continue; }
      const caseOpts: UiCaseRunOptions = { ...opts, batchId: batch.id };
      // FIX-C3: 批次未显式指定环境时，回退用例自身 env_config_id（body 传入优先，用例绑定次之），
      // 否则用例表单里绑定的环境在批量执行时会被忽略
      if (!caseOpts.envConfigId) caseOpts.envConfigId = String(exists.env_config_id || "");
      const caseEnv = loadEnvBundle(db, projectId, String(caseOpts.envConfigId || ""), String(opts.baseUrl || ""));
      const execution = createRunningRecord(db, projectId, cid, caseOpts, caseEnv);
      const row = await runAndRecord(db, execution, projectId, cid, caseOpts, caseEnv);
      statuses.push(Number(row.status) || 3);
    }
  };
  await Promise.all(Array.from({ length: limit }, () => worker()));
  const passed = statuses.filter((s) => s === 2).length;
  const failed = statuses.filter((s) => s !== 2).length;
  const batchStatus = failed === 0 ? 2 : passed === 0 ? 4 : 3;
  const finishedAt = now();
  const durationMs = Date.now() - startedAt;
  batchStore.update(projectId, batch.id, {
    status: batchStatus,
    passedCases: passed,
    failedCases: failed,
    totalCases: caseIds.length,
    endTime: finishedAt,
    duration: durationMs,
  });

  // FIX-C16: 批次终态推送执行告警（整批汇总一条，参考 api-collection-runner 的用法）
  try {
    await deliverExecutionAlerts(
      "ui",
      String(batch.name || "UI 批量执行"),
      batchStatus === 2 ? "success" : "failed",
      batchStatus === 2 ? "" : `批次 ${caseIds.length} 条用例中 ${failed} 条未通过`,
      { total: caseIds.length, pass: passed, fail: failed },
    );
  } catch (alertError) {
    // 告警失败不影响批次结果本身
    console.error("[UI 批量执行] 告警推送失败:", alertError instanceof Error ? alertError.message : alertError);
  }

  // FIX-C16: 终态回写 task_executions（任务中心按 batch_id 关联；找不到记录则跳过）
  // 状态映射：批次全部成功 → success，部分失败/全失败 → failed
  try {
    const taskRow = db.prepare("SELECT id FROM task_executions WHERE batch_id=?").get(batch.id) as { id?: string } | undefined;
    if (taskRow) {
      const taskStatus = batchStatus === 2 ? "success" : "failed";
      db.prepare("UPDATE task_executions SET status=?, test_status=?, finished_at=?, duration=? WHERE batch_id=?")
        .run(taskStatus, taskStatus, finishedAt, String(durationMs), batch.id);
    }
  } catch (taskError) {
    console.error("[UI 批量执行] task_executions 回写失败:", taskError instanceof Error ? taskError.message : taskError);
  }
}
