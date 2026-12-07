import { get, insert, update, createId, now } from "./data/db.js";
import {
  renderTemplate,
  normalizeRepeatedVariablePath,
  valueAtPath,
  displayValue,
  compare,
  type AssertionOperator,
} from "./assertion-utils.js";
import {
  applyPathParams,
  extractVariable,
  runHook,
} from "./autotest/payloads.js";

export interface KeyValueItem {
  id?: string;
  key: string;
  value: string;
  enabled?: boolean;
}

export interface ApiAssertion {
  id?: string;
  source: "status" | "body" | "header" | "json";
  operator: AssertionOperator;
  target?: string;
  expected?: string;
}

/** 响应提取规则：执行成功后按 path 取响应 JSON 值，写入 scope 对应的变量 */
export interface ApiExtraction {
  id?: string;
  /** 目标变量名 */
  variable: string;
  /** 响应 JSON 路径，支持 data.token 与 $.data.token */
  path: string;
  /** 写入位置：当前用例变量 或 接口环境变量 */
  scope: "case" | "environment";
}

export interface ApiTestDefinition {
  id?: string;
  name?: string;
  method?: string;
  url?: string;
  headers?: KeyValueItem[];
  queryParams?: KeyValueItem[];
  /** 路径参数：{key,value}，执行时替换 URL 中的 {key} / :key 占位符 */
  pathParams?: KeyValueItem[];
  bodyType?: "none" | "json" | "text" | "form" | "form-data" | "binary";
  body?: string;
  assertions?: ApiAssertion[];
  variables?: Record<string, string>;
  extractions?: ApiExtraction[];
  environmentId?: string;
  timeoutMs?: number;
  /** WHartTest 对齐：前后置 hook（httprunner 风格字符串，如 "${setup_hook_xxx()}"） */
  setupHooks?: string[];
  teardownHooks?: string[];
  /** 提取元信息：变量名 → { source: "response" | "request" }，默认 response */
  extractMeta?: Record<string, { source?: "response" | "request"; [k: string]: any }>;
  /** 已加载的自定义函数（变量名 → 函数），注入 hook/模板调用 */
  customFunctions?: Record<string, (...args: any[]) => any>;
}

export interface ResolvedExtraction {
  variable: string;
  scope: "case" | "environment";
  value: string;
}

/**
 * 纯函数：根据响应 JSON 与提取规则，解析出要写回的值。
 * path 先经 renderTemplate 渲染 {{变量}}，再经 valueAtPath 取值；
 * undefined/null 跳过（避免覆盖已有值），对象/数组 JSON.stringify，其余 String。
 */
export function resolveExtractions(
  jsonBody: unknown,
  extractions: ApiExtraction[] | undefined,
  variables: Record<string, string>
): ResolvedExtraction[] {
  const results: ResolvedExtraction[] = [];
  for (const extraction of extractions || []) {
    if (!extraction.variable) continue;
    const path = renderTemplate(extraction.path || "", variables);
    const value = valueAtPath(jsonBody, path);
    if (value === undefined || value === null) continue;
    results.push({
      variable: extraction.variable,
      scope: extraction.scope === "environment" ? "environment" : "case",
      value: typeof value === "object" ? JSON.stringify(value) : String(value),
    });
  }
  return results;
}

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const HTTP_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);
/** 请求超时上限（毫秒）：防止请求永久挂起占用连接 */
const MAX_TIMEOUT_MS = 120000;

/** 安全取 URL origin，解析失败返回空串 */
function safeUrlOrigin(url: string): string {
  try { return new URL(url).origin; } catch { return ""; }
}

/** 将 Headers 对象转为 Record */
function responseHeaderObject(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {};
  headers.forEach((value, key) => { result[key] = value; });
  return result;
}

async function readLimitedBody(response: Response): Promise<{ text: string; size: number; truncated: boolean }> {
  if (!response.body) return { text: "", size: 0, truncated: false };
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let kept = 0;
  let total = 0;
  let truncated = false;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    const remaining = MAX_RESPONSE_BYTES - kept;
    if (remaining > 0) {
      const chunk = value.byteLength <= remaining ? value : value.slice(0, remaining);
      chunks.push(chunk);
      kept += chunk.byteLength;
    }
    if (total > MAX_RESPONSE_BYTES) {
      truncated = true;
      await reader.cancel();
      break;
    }
  }

  const merged = new Uint8Array(kept);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const text = new TextDecoder().decode(merged) + (truncated ? "\n\n[响应体超过 2 MB，已截断]" : "");
  const contentLength = Number(response.headers.get("content-length"));
  return { text, size: Number.isFinite(contentLength) && contentLength >= 0 ? contentLength : total, truncated };
}

/** 解析环境，返回合并后的变量与 baseUrl（环境变量优先级低于用例变量） */
function resolveEnvironment(definition: ApiTestDefinition) {
  if (!definition.environmentId) return { environment: null, variables: { ...(definition.variables || {}) } };
  const environment = get("environments", definition.environmentId);
  if (!environment) throw new Error("所选接口测试环境不存在");
  if ((environment.scope || "platform") !== "api") throw new Error("所选环境不是接口测试环境");
  const envVars = environment.variables && typeof environment.variables === "object" ? environment.variables : {};
  return { environment, variables: { ...envVars, ...(definition.variables || {}) } };
}

/** 解析目标 URL：路径参数 → 变量模板 → 查询参数拼接，返回最终绝对 URL */
function resolveRequestUrl(
  definition: ApiTestDefinition,
  variables: Record<string, string>,
  baseUrl: string,
): string {
  if (!definition.url?.trim()) throw new Error("请求 URL 不能为空");
  let requestUrl = applyPathParams(definition.url.trim(), definition.pathParams || [], variables);
  requestUrl = normalizeRepeatedVariablePath(renderTemplate(requestUrl, variables), variables);
  const resolvedBase = baseUrl ? renderTemplate(String(baseUrl), variables) : "";
  if (!/^https?:\/\//i.test(requestUrl) && !resolvedBase) {
    throw new Error("相对 URL 需要选择带有 URL 的执行环境");
  }
  const url = /^https?:\/\//i.test(requestUrl)
    ? new URL(requestUrl)
    : new URL(requestUrl, resolvedBase.endsWith("/") ? resolvedBase : `${resolvedBase}/`);
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("仅支持 HTTP/HTTPS 请求");
  for (const item of definition.queryParams || []) {
    if (item.enabled === false || !item.key.trim()) continue;
    url.searchParams.append(renderTemplate(item.key, variables), renderTemplate(item.value || "", variables));
  }
  return url.toString();
}

/** 构建请求头（渲染变量、跳过禁用项） */
function buildRequestHeaders(
  headers: KeyValueItem[] | undefined,
  variables: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const item of headers || []) {
    if (item.enabled === false || !item.key.trim()) continue;
    out[renderTemplate(item.key.trim(), variables)] = renderTemplate(item.value || "", variables);
  }
  return out;
}

/** 执行 setup hooks，把非空返回值合并回变量作用域 */
function applySetupHooks(
  hooks: string[] | undefined,
  hookContext: Record<string, unknown>,
  variables: Record<string, string>,
  customFunctions: ApiTestDefinition["customFunctions"],
): void {
  for (const hook of hooks || []) {
    let hookResult: unknown;
    try {
      hookResult = runHook(hook, hookContext, customFunctions);
    } catch (hookErr: any) {
      throw new Error(`setup hook 失败: ${hookErr?.message || hookErr}`);
    }
    if (hookResult !== undefined && hookResult !== null && typeof hookResult === "object" && !Array.isArray(hookResult)) {
      Object.assign(variables, Object.fromEntries(Object.entries(hookResult).map(([k, v]) => [k, String(v)])));
    }
  }
}

/** 按请求体类型规范化请求体（表单行 → x-www-form-urlencoded） */
function normalizeRequestBody(bodyType: string, requestBody: string): string {
  if (bodyType !== "form" && bodyType !== "form-data") return requestBody;
  try {
    const parsed = JSON.parse(requestBody);
    if (Array.isArray(parsed)) {
      const params = new URLSearchParams();
      for (const item of parsed) {
        if (!item || typeof item !== "object") continue;
        const key = String((item as Record<string, unknown>).key ?? "");
        if (!key) continue;
        params.append(key, String((item as Record<string, unknown>).value ?? ""));
      }
      return params.toString();
    }
  } catch { /* 已经是编码后的表单字符串 */ }
  return requestBody;
}

/** 按请求体类型补充 Content-Type，返回是否需要发送请求体 */
function applyBodyContentType(
  bodyType: string,
  requestBody: string,
  requestHeaders: Record<string, string>,
): boolean {
  const headerNames = Object.keys(requestHeaders).map((key) => key.toLowerCase());
  if (bodyType === "json") {
    if (requestBody.trim()) JSON.parse(requestBody);
    if (!headerNames.includes("content-type")) requestHeaders["Content-Type"] = "application/json";
  } else if (bodyType === "form" || bodyType === "form-data") {
    if (!headerNames.includes("content-type")) requestHeaders["Content-Type"] = "application/x-www-form-urlencoded";
  } else if (bodyType === "binary") {
    if (!headerNames.includes("content-type")) requestHeaders["Content-Type"] = "application/octet-stream";
  } else if (bodyType === "text" && !headerNames.includes("content-type")) {
    requestHeaders["Content-Type"] = "text/plain; charset=utf-8";
  }
  return true;
}

/** 评估全部断言，返回断言结果数组 */
function evaluateAssertions(
  assertions: ApiAssertion[] | undefined,
  variables: Record<string, string>,
  responseStatus: number,
  responseHeaders: Record<string, string>,
  responseBody: string,
  jsonBody: unknown,
) {
  return (assertions || []).map((assertion) => {
    const expected = renderTemplate(assertion.expected || "", variables);
    let actual: unknown;
    let message = "";
    if (assertion.source === "status") {
      actual = responseStatus;
      message = `状态码 ${responseStatus}`;
    } else if (assertion.source === "body") {
      actual = responseBody;
      message = "响应体";
    } else if (assertion.source === "header") {
      actual = responseHeaders[(assertion.target || "").toLowerCase()];
      message = `响应头 ${assertion.target || ""}`;
    } else {
      actual = jsonBody === undefined ? undefined : valueAtPath(jsonBody, assertion.target || "");
      message = `JSON ${assertion.target || "$"}`;
    }
    const passed = compare(actual, assertion.operator, expected);
    return {
      id: assertion.id || createId(),
      source: assertion.source,
      operator: assertion.operator,
      target: assertion.target || "",
      expected,
      actual: displayValue(actual),
      passed,
      message: `${message} ${passed ? "断言通过" : "断言失败"}`,
    };
  });
}

/** 成功后把提取值写回用例/环境变量，并返回本次解析出的值。
 * 即使没有 definition.id，也必须返回提取结果；仅在存在对应持久化目标时写回。
 */
function runExtractions(
  definition: ApiTestDefinition,
  caseId: string,
  jsonBody: unknown,
  requestBody: string,
): Record<string, string> {
  const extractedVariables: Record<string, string> = {};
  if (!definition.extractions?.length) return extractedVariables;
  let requestJson: unknown;
  try { requestJson = JSON.parse(requestBody); } catch { requestJson = undefined; }
  for (const item of definition.extractions) {
    const meta = definition.extractMeta?.[item.variable] || {};
    const source: "response" | "request" = meta.source === "request" ? "request" : "response";
    const value = extractVariable(item.path || "", jsonBody, requestJson, source);
    if (value === undefined || value === null) continue;
    const resolvedValue = typeof value === "object" ? JSON.stringify(value) : String(value);
    extractedVariables[item.variable] = resolvedValue;
    const resolved = { ...item, value: resolvedValue };
    try {
      if (resolved.scope === "environment") {
        if (!definition.environmentId) continue;
        const env = get("environments", definition.environmentId);
        if (!env) continue;
        update("environments", definition.environmentId, { variables: JSON.stringify({ ...(env.variables || {}), [resolved.variable]: resolved.value }) });
      } else {
        if (!caseId) continue;
        const caseRow = get("api_cases", caseId);
        if (!caseRow) continue;
        update("api_cases", caseId, { variables: JSON.stringify({ ...(caseRow.variables || {}), [resolved.variable]: resolved.value }) });
      }
    } catch (error) {
      console.error(`[API 提取] ${resolved.variable} 写回失败:`, error instanceof Error ? error.message : error);
    }
  }
  return extractedVariables;
}

/** 执行 teardown hooks（失败仅记录，不改变用例结论） */
function applyTeardownHooks(
  hooks: string[] | undefined,
  hookContext: Record<string, unknown>,
  response: { status: number; headers: Record<string, string>; body: unknown },
  variables: Record<string, string>,
  customFunctions: ApiTestDefinition["customFunctions"],
): void {
  for (const hook of hooks || []) {
    try {
      runHook(hook, { ...hookContext, response, variables }, customFunctions);
    } catch (hookErr: any) {
      console.error(`[API teardown hook] ${hook}:`, hookErr?.message || hookErr);
    }
  }
}

/** 执行 HTTP 请求并解析响应（超时中止 + 2MB 截断 + JSON 解析） */
async function executeRequest(
  method: string,
  requestUrl: string,
  requestHeaders: Record<string, string>,
  requestBody: string,
  canSendBody: boolean,
  timeoutMs: number,
): Promise<{ response: Response; responseHeaders: Record<string, string>; responseData: { text: string; size: number; truncated: boolean }; jsonBody: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(requestUrl, {
      method,
      headers: requestHeaders,
      body: canSendBody ? requestBody : undefined,
      signal: controller.signal,
      redirect: "follow",
    });
    const responseHeaders = responseHeaderObject(response.headers);
    // Keep the abort timer active while consuming a streaming response body.
    const responseData = await readLimitedBody(response);
    let jsonBody: unknown;
    try { jsonBody = JSON.parse(responseData.text); } catch { jsonBody = undefined; }
    return { response, responseHeaders, responseData, jsonBody };
  } finally {
    clearTimeout(timer);
  }
}

/** 构造成功/失败结果行（断言结论已定） */
function buildResultRow(
  executionId: string,
  caseId: string,
  caseName: string,
  method: string,
  requestUrl: string,
  requestBody: string,
  requestHeaders: Record<string, string>,
  assertionResults: Array<Record<string, unknown>>,
  status: string,
  responseStatus: number | null,
  duration: number,
  responseBody: string,
  responseSize: number,
  responseHeaders: Record<string, string>,
  errorMessage: string | null,
) {
  return {
    id: executionId,
    case_id: caseId,
    case_name: caseName,
    status,
    method,
    url: requestUrl,
    status_code: responseStatus,
    duration,
    response_size: responseSize,
    request_headers: JSON.stringify(requestHeaders),
    request_body: requestBody,
    response_headers: JSON.stringify(responseHeaders),
    response_body: responseBody,
    assertion_results: JSON.stringify(assertionResults),
    error_message: errorMessage,
    created_at: now(),
  };
}

/** 由断言失败列表拼错误摘要（供集合报告 / Allure / Excel 透传展示） */
function summarizeAssertionFailures(
  failed: Array<{ source: string; target?: string; expected: string; actual: string }>,
  responseStatus: number,
): string | null {
  if (!failed.length) return null;
  return failed
    .map((item) => `${item.source === "status" ? `状态码 ${responseStatus}` : `${item.source} ${item.target || ""}`} 期望 ${item.expected}，实际 ${item.actual}`)
    .join("；");
}

export async function runApiTest(definition: ApiTestDefinition) {
  const startedAt = Date.now();
  const caseId = definition.id || "";
  const caseName = definition.name?.trim() || "未命名接口请求";
  const method = (definition.method || "GET").toUpperCase();
  const executionId = `api-exec-${createId()}`;
  const requestHeaders: Record<string, string> = {};
  let requestBody = "";
  let requestUrl = definition.url || "";

  try {
    if (!HTTP_METHODS.has(method)) throw new Error(`不支持的请求方法: ${method}`);

    const { environment, variables } = resolveEnvironment(definition);
    const baseUrl = environment?.url ? String(environment.url) : "";
    requestUrl = resolveRequestUrl(definition, variables, baseUrl);
    Object.assign(requestHeaders, buildRequestHeaders(definition.headers, variables));

    const hookContext: Record<string, unknown> = {
      variables,
      headers: requestHeaders,
      baseUrl: baseUrl || safeUrlOrigin(requestUrl),
      request: { method, url: requestUrl, headers: requestHeaders },
    };
    applySetupHooks(definition.setupHooks, hookContext, variables, definition.customFunctions);

    const bodyType = definition.bodyType || "none";
    const canSendBody = method !== "GET" && method !== "HEAD" && bodyType !== "none";
    if (canSendBody) {
      requestBody = renderTemplate(definition.body || "", variables);
      requestBody = normalizeRequestBody(bodyType, requestBody);
      applyBodyContentType(bodyType, requestBody, requestHeaders);
    }

    const timeoutMs = Math.min(Math.max(Number(definition.timeoutMs) || 30000, 1000), MAX_TIMEOUT_MS);
    const { response, responseHeaders, responseData, jsonBody } = await executeRequest(
      method, requestUrl, requestHeaders, requestBody, canSendBody, timeoutMs,
    );

    const assertionResults = evaluateAssertions(
      definition.assertions, variables, response.status, responseHeaders, responseData.text, jsonBody,
    );
    const status = assertionResults.every((item) => item.passed) ? "success" : "failed";
    const duration = Date.now() - startedAt;
    const errorMessage = summarizeAssertionFailures(
      assertionResults.filter((item) => !item.passed), response.status,
    );

    const row = buildResultRow(
      executionId, caseId, caseName, method, requestUrl, requestBody, requestHeaders,
      assertionResults, status, response.status, duration, responseData.text, responseData.size,
      responseHeaders, errorMessage,
    );
    insert("api_executions", row);
    const extractedVariables = status === "success"
      ? runExtractions(definition, caseId, jsonBody, requestBody)
      : {};
    applyTeardownHooks(
      definition.teardownHooks, hookContext,
      { status: response.status, headers: responseHeaders, body: jsonBody ?? responseData.text },
      variables, definition.customFunctions,
    );
    return {
      ...row,
      request_headers: requestHeaders,
      response_headers: responseHeaders,
      assertion_results: assertionResults,
      request_url: requestUrl,
      extracted_variables: extractedVariables,
    };
  } catch (error) {
    const duration = Date.now() - startedAt;
    const message = error instanceof Error
      ? (error.name === "AbortError" ? "请求超时" : error.message)
      : String(error);
    const row = buildResultRow(
      executionId, caseId, caseName, method, requestUrl, requestBody, requestHeaders,
      [], "error", null, duration, "", 0, {}, message,
    );
    try {
      insert("api_executions", row);
    } catch (persistError) {
      // 落库失败不能逃逸出 catch 分支，否则会变成 unhandledRejection 崩溃进程
      console.error("[API Test] 执行失败记录落库失败:", persistError instanceof Error ? persistError.message : persistError);
    }
    return {
      ...row,
      request_headers: requestHeaders,
      response_headers: {},
      assertion_results: [],
      request_url: requestUrl,
      extracted_variables: {},
    };
  }
}
