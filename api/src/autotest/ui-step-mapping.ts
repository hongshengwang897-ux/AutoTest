/**
 * AutoTest UI 自动化 — 步骤映射纯函数
 *
 * 对齐 WHartTest executor.py 的行为契约：
 * - 9 种定位策略（css/xpath/id/name/text/role/placeholder/label/test_id）+ 备用定位降级
 * - 操作分类：页面级（goto/wait/...）/ 元素级（click/fill/...）/ 断言（assert_*）
 * - 条件表达式安全求值（node:vm，无 IO，超时保护）
 *
 * 纯函数不依赖数据库/浏览器，便于单测。
 */
import vm from "node:vm";

/** 9 种定位策略（与前端 LocatorType / WHartTest LOCATOR_TYPE_CHOICES 一致） */
export const LOCATOR_TYPES = ["css", "xpath", "text", "role", "label", "placeholder", "test_id", "id", "name"] as const;
export type LocatorType = (typeof LOCATOR_TYPES)[number];

/** 元素定位形状（来自 ui_elements 行，camelCase） */
export interface LocatorSpec {
  locatorType?: string;
  locatorValue?: string;
  locatorIndex?: number;
  backup1Type?: string;
  backup1Value?: string;
  backup1Index?: number;
  backup2Type?: string;
  backup2Value?: string;
  backup2Index?: number;
  isIframe?: boolean;
  iframeLocator?: string;
  waitTime?: number;
}

/** 单个定位候选：类型 + 表达式 + 下标 */
export interface LocatorCandidate {
  type: string;
  value: string;
  index: number | null;
}

/**
 * 把元素定位信息展开为依次尝试的候选序列（主 → 备用1 → 备用2）。
 * 跳过空表达式；与 executor.py 的 locators_to_try 语义一致。
 */
export function resolveLocatorCandidates(spec: LocatorSpec | null | undefined): LocatorCandidate[] {
  if (!spec) return [];
  const candidates: LocatorCandidate[] = [];
  const push = (type?: string, value?: string, index?: number | null) => {
    if (!value || !String(value).trim()) return;
    candidates.push({ type: String(type || "css"), value: String(value), index: index ?? null });
  };
  push(spec.locatorType, spec.locatorValue, spec.locatorIndex ?? null);
  push(spec.backup1Type, spec.backup1Value, spec.backup1Index ?? null);
  push(spec.backup2Type, spec.backup2Value, spec.backup2Index ?? null);
  return candidates;
}

/** iframe 多层分割：">>>" 或 ">>" 分隔，逐层 frame_locator（对齐 executor.py L1457-1463） */
export function splitIframePath(iframeLocator: string): string[] {
  const raw = String(iframeLocator || "").trim();
  if (!raw) return [];
  if (raw.includes(">>>")) return raw.split(">>>").map((s) => s.trim()).filter(Boolean);
  if (raw.includes(">>")) return raw.split(">>").map((s) => s.trim()).filter(Boolean);
  return [raw];
}

/** 单个候选是否有效（类型合法 + 表达式非空） */
export function isValidCandidate(c: LocatorCandidate): boolean {
  return LOCATOR_TYPES.includes(c.type as LocatorType) && Boolean(c.value.trim());
}

/** 页面级操作（不需要元素定位器） */
export const PAGE_OPERATIONS = new Set([
  "goto", "navigate", "reload", "go_back", "go_forward",
  "wait", "wait_load", "wait_network", "switch_tab", "screenshot",
]);

/** 元素级操作（需要元素定位器） */
export const ELEMENT_OPERATIONS = new Set([
  "click", "dblclick", "double_click", "right_click",
  "fill", "type", "input", "clear", "check", "uncheck",
  "select", "select_option", "hover", "focus", "press", "upload",
]);

/** 断言操作前缀（assert_visible / assert_text / ...） */
export const ASSERT_PREFIX = "assert_";

/** 断言类型（对齐 executor.py assert_operations） */
export const ASSERT_TYPES = new Set([
  "visible", "hidden", "enabled", "disabled", "checked",
  "text", "value", "contain_text", "url", "title", "count",
]);

export type OperationKind = "page" | "element" | "assert" | "unknown";

/** 操作分类：opeKey → page / element / assert / unknown */
export function classifyOperation(opeKey: string): OperationKind {
  const key = String(opeKey || "").trim().toLowerCase();
  if (!key) return "unknown";
  if (PAGE_OPERATIONS.has(key)) return "page";
  if (ELEMENT_OPERATIONS.has(key)) return "element";
  if (key.startsWith(ASSERT_PREFIX)) {
    const assertType = key.slice(ASSERT_PREFIX.length);
    return ASSERT_TYPES.has(assertType) ? "assert" : "unknown";
  }
  return "unknown";
}

/**
 * 解析断言类型。
 * 两种来源：opeKey="assert_visible"（前缀式）或 opeKey="assert" + opeValue.assertion="text"（录制器式）。
 * 返回 null 表示无法识别。
 */
export function resolveAssertionType(opeKey: string, opeValue: Record<string, unknown>): string | null {
  const key = String(opeKey || "").trim().toLowerCase();
  if (key.startsWith(ASSERT_PREFIX)) {
    const t = key.slice(ASSERT_PREFIX.length);
    return ASSERT_TYPES.has(t) ? t : null;
  }
  const fromValue = String(opeValue?.assertion || "").trim().toLowerCase();
  if (fromValue) return ASSERT_TYPES.has(fromValue) ? fromValue : null;
  return null;
}

/** 断言是否作用于页面级（url/title），无需元素定位器 */
export function isPageLevelAssertion(assertType: string): boolean {
  return assertType === "url" || assertType === "title";
}

/** 解析 opeValue JSON 文本为对象（容错：空/非法返回 {}） */
export function parseOpeValue(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === "object") return raw as Record<string, unknown>;
  const text = String(raw ?? "").trim();
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** 取操作输入值：opeValue.value / opeValue.expected / opeValue.text 统一转字符串 */
export function operationInput(opeValue: Record<string, unknown>): string {
  const raw = opeValue.value ?? opeValue.expected ?? opeValue.text ?? "";
  return raw == null ? "" : String(raw);
}

/** 取操作超时（毫秒），默认 5000，范围 100~60000 */
export function operationTimeout(opeValue: Record<string, unknown>): number {
  const raw = Number(opeValue.timeout ?? opeValue.timeoutMs ?? 5000);
  if (!Number.isFinite(raw)) return 5000;
  return Math.min(Math.max(Math.round(raw), 100), 60000);
}

/** 等待时长解析：毫秒；>60000 视为异常值截断（对齐 executor.py 防呆逻辑的保守版） */
export function parseWaitMs(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 1000;
  return Math.min(Math.round(n), 60000);
}

/**
 * 条件表达式安全求值（stepType 4 条件判断）。
 * 仅注入变量与安全全局（Math/JSON/Boolean/Number/String），无 IO、无 process/require。
 * 表达式需返回真值；任何异常返回 false 并带原因。
 */
export function evaluateCondition(
  expression: string,
  variables: Record<string, unknown> = {},
): { ok: boolean; value: boolean; error?: string } {
  const code = String(expression || "").trim();
  if (!code) return { ok: false, value: false, error: "条件表达式为空" };
  // 拒绝明显的危险语法：函数定义/链式原型/赋值（==、===、>=、<=、!= 除外）
  if (/\b(function|=>|import|require|process|globalThis)\b/.test(code)) {
    return { ok: false, value: false, error: "条件表达式包含不允许的语法（仅支持比较/逻辑运算）" };
  }
  if (/(?<![=!<>])(?<!==)(?<![><])=(?!=)/.test(code)) {
    return { ok: false, value: false, error: "条件表达式不支持赋值（仅支持比较/逻辑运算）" };
  }
  const sandbox: Record<string, unknown> = Object.create(null);
  // FIX-P0-VM：变量经 JSON 往返注入，在 VM realm 内重建为 VM 对象（宿主嵌套对象是逃逸向量：
  // `variables.constructor.constructor('return process')()` 可拿到宿主 process）。
  // Math/JSON/Boolean/Number/String 是每个 VM context 自带的 realm 内建对象，无需（也不应）注入宿主版本。
  let varsJson = "{}";
  try {
    varsJson = JSON.stringify(variables ?? {}) || "{}";
  } catch {
    for (const [k, v] of Object.entries(variables ?? {})) {
      if (v === null || ["string", "number", "boolean"].includes(typeof v)) {
        varsJson = varsJson.slice(0, -1) + (varsJson === "{}" ? "" : ",") + `${JSON.stringify(k)}: ${JSON.stringify(v)}}`;
      }
    }
  }
  try {
    const ctx = vm.createContext(sandbox);
    vm.runInContext(`Object.assign(globalThis, ${varsJson});`, ctx, { filename: "ui-condition:bootstrap.js" });
    const result = vm.runInContext(`Boolean(${code})`, ctx, { filename: "ui-condition.js", timeout: 500 });
    return { ok: true, value: Boolean(result) };
  } catch (err) {
    return { ok: false, value: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * 自定义代码执行（stepType 5）。
 * WHartTest 用 Python；本地技术栈为 Node，故此处以 JS 沙箱执行（语义等价的本地实现）。
 * 沙箱注入 variables + 安全全局，返回值为对象时合并回变量作用域。
 */
export function runCustomCode(
  code: string,
  variables: Record<string, unknown> = {},
): { ok: boolean; merged: Record<string, string>; error?: string } {
  const body = String(code || "").trim();
  if (!body) return { ok: true, merged: {} };
  // FIX-P0-VM：与 evaluateCondition 同源加固——变量经 JSON 往返注入（VM realm 内重建），
  // console 在 VM realm 内构造，不注入宿主 Math/JSON/Date/String 等（context 自带 realm 版本），
  // 保留硬超时 3000ms。
  let varsJson = "{}";
  try {
    varsJson = JSON.stringify(variables ?? {}) || "{}";
  } catch {
    const parts: string[] = [];
    for (const [k, v] of Object.entries(variables ?? {})) {
      if (v === null || ["string", "number", "boolean"].includes(typeof v)) {
        parts.push(`${JSON.stringify(k)}: ${JSON.stringify(v)}`);
      }
    }
    varsJson = `{${parts.join(",")}}`;
  }
  const sandbox: Record<string, unknown> = Object.create(null);
  try {
    const ctx = vm.createContext(sandbox);
    vm.runInContext(
      `globalThis.console = { log(){}, warn(){}, error(){}, info(){} };
       Object.assign(globalThis, ${varsJson});`,
      ctx,
      { filename: "ui-custom-code:bootstrap.js" },
    );
    const result = vm.runInContext(`(() => {\n${body}\n})()`, ctx, { filename: "ui-custom-code.js", timeout: 3000 });
    const merged: Record<string, string> = {};
    if (result && typeof result === "object" && !Array.isArray(result)) {
      for (const [k, v] of Object.entries(result as Record<string, unknown>)) merged[k] = String(v);
    }
    return { ok: true, merged };
  } catch (err) {
    return { ok: false, merged: {}, error: err instanceof Error ? err.message : String(err) };
  }
}

/** 解析自定义变量（stepType 3）：custom 文本为 JSON 对象 {name: value} */
export function parseCustomVariables(raw: unknown): Record<string, string> {
  const text = String(raw ?? "").trim();
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) out[k] = String(v);
    return out;
  } catch {
    return {};
  }
}
