import { get, insert, createId, now } from "./data/db.js";
import { renderTemplate, normalizeRepeatedVariablePath, valueAtPath, displayValue, compare, } from "./assertion-utils.js";
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const HTTP_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);
/** 将 Headers 对象转为 Record */
function responseHeaderObject(headers) {
    const result = {};
    headers.forEach((value, key) => { result[key] = value; });
    return result;
}
async function readLimitedBody(response) {
    if (!response.body)
        return { text: "", size: 0, truncated: false };
    const reader = response.body.getReader();
    const chunks = [];
    let kept = 0;
    let total = 0;
    let truncated = false;
    while (true) {
        const { done, value } = await reader.read();
        if (done)
            break;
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
export async function runApiTest(definition) {
    const startedAt = Date.now();
    const caseId = definition.id || "";
    const caseName = definition.name?.trim() || "未命名接口请求";
    const method = (definition.method || "GET").toUpperCase();
    const executionId = `api-exec-${createId()}`;
    // 共享执行上下文：requestUrl/requestHeaders/requestBody 在准备阶段被逐步填充，
    // 失败兜底需要拿到「抛错那一刻」的部分状态（与原实现的变量语义逐分支等价）
    const ctx = {
        requestUrl: definition.url || "",
        requestHeaders: {},
        requestBody: "",
    };
    try {
        prepareApiRequestContext(definition, method, ctx);
        const canSendBody = buildApiRequestBody(definition, method, ctx);
        const execution = await executeApiRequest(definition, ctx, method, canSendBody);
        const assertionResults = evaluateApiAssertions(definition.assertions || [], execution, ctx.variables);
        const row = buildExecutionRow({ startedAt, caseId, caseName, method, executionId, ctx, execution, assertionResults });
        insert("api_executions", row);
        return { ...row, request_headers: ctx.requestHeaders, response_headers: execution.responseHeaders, assertion_results: assertionResults };
    }
    catch (error) {
        return persistFailedApiExecution(error, { startedAt, caseId, caseName, method, executionId, ctx });
    }
}

// ---- 请求准备阶段 ----

/** 校验请求方法与 URL 基本合法性（与原实现相同的两条前置校验） */
function validateApiRequestBasics(method, requestUrl) {
    if (!HTTP_METHODS.has(method))
        throw new Error(`不支持的请求方法: ${method}`);
    if (!requestUrl.trim())
        throw new Error("请求 URL 不能为空");
}

/** 解析并校验接口测试环境（存在性与 scope），未选择环境时返回 null */
function resolveApiEnvironment(definition) {
    const environment = definition.environmentId ? get("environments", definition.environmentId) : null;
    if (definition.environmentId && !environment)
        throw new Error("所选接口测试环境不存在");
    if (environment && (environment.scope || "platform") !== "api")
        throw new Error("所选环境不是接口测试环境");
    return environment;
}

/** 合并环境变量与用例级变量（用例变量优先覆盖） */
function buildApiVariables(definition, environment) {
    return {
        ...(environment?.variables && typeof environment.variables === "object" ? environment.variables : {}),
        ...(definition.variables || {}),
    };
}

/** 渲染 URL 模板、拼接 baseUrl、追加 query 参数，得到最终请求 URL（写入 ctx） */
function buildApiRequestUrl(definition, ctx, environment) {
    const variables = ctx.variables;
    ctx.requestUrl = normalizeRepeatedVariablePath(renderTemplate(ctx.requestUrl.trim(), variables), variables);
    const baseUrl = environment?.url ? renderTemplate(String(environment.url), variables) : "";
    if (!/^https?:\/\//i.test(ctx.requestUrl) && !baseUrl) {
        throw new Error("相对 URL 需要选择带有 URL 的执行环境");
    }
    const url = /^https?:\/\//i.test(ctx.requestUrl)
        ? new URL(ctx.requestUrl)
        : new URL(ctx.requestUrl, baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
        throw new Error("仅支持 HTTP/HTTPS 请求");
    }
    appendQueryParams(url, definition, variables);
    ctx.requestUrl = url.toString();
}

/** 把启用的 query 参数渲染后追加到 URL（禁用项与空 key 跳过） */
function appendQueryParams(url, definition, variables) {
    for (const item of definition.queryParams || []) {
        if (item.enabled === false || !item.key.trim())
            continue;
        url.searchParams.append(renderTemplate(item.key, variables), renderTemplate(item.value || "", variables));
    }
}

/** 把启用的请求头渲染后写入 ctx.requestHeaders（禁用项与空 key 跳过） */
function buildApiRequestHeaders(definition, ctx) {
    for (const item of definition.headers || []) {
        if (item.enabled === false || !item.key.trim())
            continue;
        ctx.requestHeaders[renderTemplate(item.key.trim(), ctx.variables)] = renderTemplate(item.value || "", ctx.variables);
    }
}

/** 请求准备阶段编排：基本校验 → 环境 → 变量 → URL → 请求头（顺序与原实现一致） */
function prepareApiRequestContext(definition, method, ctx) {
    validateApiRequestBasics(method, ctx.requestUrl);
    const environment = resolveApiEnvironment(definition);
    ctx.variables = buildApiVariables(definition, environment);
    buildApiRequestUrl(definition, ctx, environment);
    buildApiRequestHeaders(definition, ctx);
}

// ---- 请求体构造 ----

/** 按 bodyType 补全默认 Content-Type；json 类型先做 JSON 合法性校验（与原实现同序） */
function applyApiBodyContentDefaults(bodyType, requestBody, requestHeaders) {
    const headerNames = Object.keys(requestHeaders).map((key) => key.toLowerCase());
    if (bodyType === "json") {
        if (requestBody.trim())
            JSON.parse(requestBody);
        if (!headerNames.includes("content-type"))
            requestHeaders["Content-Type"] = "application/json";
    }
    else if (bodyType === "form" && !headerNames.includes("content-type")) {
        requestHeaders["Content-Type"] = "application/x-www-form-urlencoded";
    }
    else if (bodyType === "text" && !headerNames.includes("content-type")) {
        requestHeaders["Content-Type"] = "text/plain; charset=utf-8";
    }
}

/** 构造请求体（渲染模板）并补全 Content-Type，返回是否随请求发送 body */
function buildApiRequestBody(definition, method, ctx) {
    const bodyType = definition.bodyType || "none";
    const canSendBody = method !== "GET" && method !== "HEAD" && bodyType !== "none";
    if (!canSendBody)
        return false;
    ctx.requestBody = renderTemplate(definition.body || "", ctx.variables);
    applyApiBodyContentDefaults(bodyType, ctx.requestBody, ctx.requestHeaders);
    return true;
}

// ---- 请求执行 ----

/** 尝试把响应体解析为 JSON，失败时返回 undefined（与原实现一致） */
function parseJsonBody(text) {
    try {
        return JSON.parse(text);
    }
    catch {
        return undefined;
    }
}

/** 发起 fetch 请求（带超时中断），读取受限响应体并解析响应头/JSON */
async function executeApiRequest(definition, ctx, method, canSendBody) {
    const timeoutMs = Math.min(Math.max(Number(definition.timeoutMs) || 30000, 1000), 120000);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
        response = await fetch(ctx.requestUrl, {
            method,
            headers: ctx.requestHeaders,
            body: canSendBody ? ctx.requestBody : undefined,
            signal: controller.signal,
            redirect: "follow",
        });
    }
    finally {
        clearTimeout(timer);
    }
    const responseHeaders = responseHeaderObject(response.headers);
    const responseData = await readLimitedBody(response);
    return { response, responseHeaders, responseData, jsonBody: parseJsonBody(responseData.text) };
}

// ---- 响应断言 ----

/** 断言来源 → 取值函数查找表（status/body/header 三种直取来源；用 Map 避免原型键误命中） */
const API_ASSERTION_SOURCE_RESOLVERS = new Map([
    ["status", (assertion, execution) => ({
            actual: execution.response.status,
            message: `状态码 ${execution.response.status}`,
        })],
    ["body", (_assertion, execution) => ({
            actual: execution.responseData.text,
            message: "响应体",
        })],
    ["header", (assertion, execution) => ({
            actual: execution.responseHeaders[(assertion.target || "").toLowerCase()],
            message: `响应头 ${assertion.target || ""}`,
        })],
]);

/** 未命中查找表时按 JSONPath 从响应 JSON 取值（与原 else 分支逐字等价） */
function resolveJsonPathAssertionTarget(assertion, execution) {
    return {
        actual: execution.jsonBody === undefined ? undefined : valueAtPath(execution.jsonBody, assertion.target || ""),
        message: `JSON ${assertion.target || "$"}`,
    };
}

/** 按断言来源解析 actual 值与描述前缀 */
function resolveAssertionTarget(assertion, execution) {
    const resolver = API_ASSERTION_SOURCE_RESOLVERS.get(assertion.source);
    if (resolver)
        return resolver(assertion, execution);
    return resolveJsonPathAssertionTarget(assertion, execution);
}

/** 执行单条断言：渲染期望值 → 取 actual → compare 比较 → 组装结果对象 */
function evaluateSingleApiAssertion(assertion, execution, variables) {
    const expected = renderTemplate(assertion.expected || "", variables);
    const { actual, message } = resolveAssertionTarget(assertion, execution);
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
}

/** 批量执行用例断言（无断言配置时返回空数组） */
function evaluateApiAssertions(assertions, execution, variables) {
    return assertions.map((assertion) => evaluateSingleApiAssertion(assertion, execution, variables));
}

// ---- 结果落库 ----

/** 组装成功执行的落库行（字段与原实现一一对应） */
function buildExecutionRow(meta) {
    const { startedAt, caseId, caseName, method, executionId, ctx, execution, assertionResults } = meta;
    const status = assertionResults.every((item) => item.passed) ? "success" : "failed";
    const duration = Date.now() - startedAt;
    return {
        id: executionId,
        case_id: caseId,
        case_name: caseName,
        status,
        method,
        url: ctx.requestUrl,
        status_code: execution.response.status,
        duration,
        response_size: execution.responseData.size,
        request_headers: JSON.stringify(ctx.requestHeaders),
        request_body: ctx.requestBody,
        response_headers: JSON.stringify(execution.responseHeaders),
        response_body: execution.responseData.text,
        assertion_results: JSON.stringify(assertionResults),
        error_message: null,
        created_at: now(),
    };
}

/** 失败兜底：分类错误信息（超时/普通错误）、组装错误行并尽力落库 */
function persistFailedApiExecution(error, meta) {
    const { startedAt, caseId, caseName, method, executionId, ctx } = meta;
    const duration = Date.now() - startedAt;
    const message = error instanceof Error
        ? (error.name === "AbortError" ? "请求超时" : error.message)
        : String(error);
    const row = {
        id: executionId,
        case_id: caseId,
        case_name: caseName,
        status: "error",
        method,
        url: ctx.requestUrl,
        status_code: null,
        duration,
        response_size: 0,
        request_headers: JSON.stringify(ctx.requestHeaders),
        request_body: ctx.requestBody,
        response_headers: JSON.stringify({}),
        response_body: "",
        assertion_results: JSON.stringify([]),
        error_message: message,
        created_at: now(),
    };
    try {
        insert("api_executions", row);
    }
    catch (persistError) {
        // 落库失败不能逃逸出 catch 分支，否则会变成 unhandledRejection 崩溃进程
        console.error("[API Test] 执行失败记录落库失败:", persistError instanceof Error ? persistError.message : persistError);
    }
    return { ...row, request_headers: ctx.requestHeaders, response_headers: {}, assertion_results: [] };
}
//# sourceMappingURL=api-test-runner.js.map
