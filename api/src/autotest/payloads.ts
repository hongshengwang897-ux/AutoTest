/**
 * AutoTest 接口执行 — payload 纯函数
 *
 * 对齐 WHartTest `api_interfaces/payloads.py`：
 * - applyPathParams：替换 URL 中的 {param} / { param } / :param 占位符
 * - renderTemplate：渲染 {{var}} / $var 模板
 * - extractFromResponse：按点路径 / 数组下标取值（jmespath 子集）
 * - resolveExtractSource：按 extract_meta.source 决定从 response 还是 request 取
 * - runHooks：受限沙箱执行 setup/teardown hook（node:vm）
 */
import vm from "node:vm";

export interface KeyValueItem {
  key: string;
  value: string;
  enabled?: boolean;
}

/** 展开 {key,value,enabled} 数组为 Record；跳过 disabled */
export function flattenKeyValuePairs(items: KeyValueItem[] | undefined | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const it of items || []) {
    if (it.enabled === false) continue;
    const key = String(it.key ?? "");
    if (!key) continue;
    out[key] = String(it.value ?? "");
  }
  return out;
}

/**
 * 把路径参数替换进 URL。支持 {param} / { param } / :param（后跟 /?# 或结尾）。
 * 参数值支持 $var / ${var} 变量引用。
 */
export function applyPathParams(
  url: string,
  pathParams: KeyValueItem[] | undefined | null,
  variables: Record<string, string> = {},
): string {
  if (!url) return "";
  const flattened = flattenKeyValuePairs(pathParams);
  if (!Object.keys(flattened).length) return url;

  let result = url;
  for (const [key, val] of Object.entries(flattened)) {
    const resolved = resolveVar(val, variables);
    const valStr = resolved == null ? "" : String(resolved);
    // {param} / { param } 两种写法
    result = result.replace(new RegExp(`\\{\\s*${escapeRegex(key)}\\s*\\}`, "g"), valStr);
    // :param 写法（后跟 / ? # 或结尾）
    result = result.replace(new RegExp(`:${escapeRegex(key)}(?=(/|\\?|#|$))`, "g"), valStr);
  }
  return result;
}

/** 模板渲染：{{var}} 与 $var 两种风格（$var 仅当整个值恰好是 $var 时替换） */
export function renderTemplate(value: string, variables: Record<string, string> = {}): string {
  let out = value;
  out = out.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (original, key: string) =>
    Object.prototype.hasOwnProperty.call(variables, key) ? String(variables[key]) : original
  );
  out = out.replace(/\$\{([\w.-]+)\}/g, (original, key: string) =>
    Object.prototype.hasOwnProperty.call(variables, key) ? String(variables[key]) : original
  );
  // $var（非 ${} 非 {{}}，仅当整段匹配）
  out = out.replace(/^\$([\w.-]+)$/, (original, key: string) =>
    Object.prototype.hasOwnProperty.call(variables, key) ? String(variables[key]) : original
  );
  return out;
}

function resolveVar(value: string, variables: Record<string, string>): string {
  if (typeof value !== "string") return String(value);
  const trimmed = value.trim();
  if (trimmed.startsWith("${") && trimmed.endsWith("}")) {
    const key = trimmed.slice(2, -1);
    return Object.prototype.hasOwnProperty.call(variables, key) ? String(variables[key]) : value;
  }
  if (trimmed.startsWith("$")) {
    const key = trimmed.slice(1);
    return Object.prototype.hasOwnProperty.call(variables, key) ? String(variables[key]) : value;
  }
  return value;
}

/** 按点分路径取值：支持 $.data.token / data.list[0].id / data.0.id */
export function valueAtPath(value: unknown, path: string): unknown {
  const normalized = String(path || "").trim().replace(/^\$\.?/, "").replace(/\[(\d+)\]/g, ".$1");
  if (!normalized) return value;
  return normalized.split(".").filter(Boolean).reduce<unknown>((current, key) => {
    if (current === null || current === undefined || typeof current !== "object") return undefined;
    return (current as Record<string, unknown>)[key];
  }, value);
}

/**
 * 从响应或请求侧提取变量。
 * source = "request" 时从 requestBody（JSON 或字符串）提取；否则从 responseJson 提取。
 */
export function extractVariable(
  path: string,
  responseJson: unknown,
  requestBody: unknown,
  source: "response" | "request" = "response",
): unknown {
  const payload = source === "request" ? requestBody : responseJson;
  if (typeof payload === "string") {
    // JSON 请求体按对象路径读取；纯文本请求体支持空路径/$ 直接提取原文。
    try { return valueAtPath(JSON.parse(payload), path); } catch {
      const normalized = String(path || "").trim();
      return normalized === "" || normalized === "$" ? payload : undefined;
    }
  }
  return valueAtPath(payload, path);
}

/**
 * 受限沙箱执行 hook 表达式（setup_hooks / teardown_hooks）。
 * 传入字符串如 "${setup_hook_prepare_kwargs($request)}"，若为纯模板变量则返回变量值。
 * 沙箱仅暴露安全白名单：变量值、console 受限、Math/JSON、已加载自定义函数。
 */
export function runHook(
  hook: string,
  context: Record<string, unknown> = {},
  customFunctions: Record<string, (...args: any[]) => any> = {},
): unknown {
  if (!hook) return undefined;
  const trimmed = String(hook).trim();
  if (!trimmed) return undefined;

  // 纯变量引用：$var / ${var} / {{var}} → 直接返回变量值（不触发执行）
  if (/^\$\{[^}]+\}$/.test(trimmed)) {
    const key = trimmed.slice(2, -1);
    if (Object.prototype.hasOwnProperty.call(context, key)) return context[key];
  }
  if (/^\{\{[^}]+\}\}$/.test(trimmed)) {
    const key = trimmed.slice(2, -2);
    if (Object.prototype.hasOwnProperty.call(context, key)) return context[key];
  }
  if (/^\$[\w.-]+$/.test(trimmed)) {
    const key = trimmed.slice(1);
    if (Object.prototype.hasOwnProperty.call(context, key)) return context[key];
  }

  // 表达式：如 setup_hook_sleep_N_secs($response, 2) / $request 形参
  const sandbox = Object.create(null) as Record<string, unknown>;
  for (const [k, v] of Object.entries(context)) {
    if (v !== undefined) sandbox[k] = v;
  }
  // 自定义函数注入（作为顶层可调用 + $func 命名空间）
  const funcs: Record<string, (...args: any[]) => any> = {};
  for (const [name, fn] of Object.entries(customFunctions || {})) {
    funcs[name] = (...args: any[]) => fn(...args);
    sandbox[name] = funcs[name];
  }
  sandbox.$func = funcs;
  sandbox.console = { log: () => {}, warn: () => {}, error: () => {} };
  sandbox.Math = Math;
  sandbox.JSON = JSON;
  sandbox.Date = Date;
  sandbox.setTimeout = setTimeout;
  sandbox.clearTimeout = clearTimeout;

  let code = trimmed;
  if (code.startsWith("${") && code.endsWith("}")) code = code.slice(2, -1);
  // 函数字面量（箭头函数 / function 表达式）→ 立即调用以取其返回值
  if (/=>|^\s*function\b/.test(code)) {
    code = `((${code}))()`;
  } else if (/^[a-zA-Z_$][\w$]*\(/.test(code) && !code.includes("return")) {
    // 形如 setup_hook_xxx($request, 2) → 包装为表达式返回值
    code = `(() => { return ${code}; })()`;
  } else if (/^\(/.test(code) && code.endsWith(")")) {
    // 形如 (() => {...}) 或 (expression) → 直接执行
    code = `(${code})`;
  } else if (!/return|=>/.test(code) && !code.includes(";")) {
    code = `(() => { return ${code}; })()`;
  }

  const ctx = vm.createContext(sandbox);
  try {
    // vm.runInContext 是同步调用，无法通过 Promise 竞速中断；
    // 若需硬超时应改用 worker 隔离，此处依赖代码自身不阻塞事件循环。
    const result = vm.runInContext(code, ctx, { filename: `hook:${trimmed.slice(0, 40)}.js` });
    return result;
  } catch (err) {
    throw new Error(`hook 执行失败: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
