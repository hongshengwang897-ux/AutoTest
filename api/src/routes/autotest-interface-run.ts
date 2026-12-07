/**
 * AutoTest 风格接口调试 — POST /interfaces/:id/run
 *
 * 复用既有 api-test-runner 的 runApiTest（真实 HTTP 请求 + 断言 + 变量提取）。
 * 纯函数 buildRunDefinition / mapValidatorsToAssertions 便于单测。
 */
import { Router } from "express";
import { getDb } from "../data/db.js";
import { runApiTest, type ApiTestDefinition, type ApiAssertion, type KeyValueItem } from "../api-test-runner.js";
import { parseInterfaceBody } from "../autotest/interface-detail.js";
const router = Router();

function parseJson<T>(raw: any, fallback: T): T {
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw !== "string") return raw as T;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

interface RunBody {
  projectId?: string;
  environmentId?: string;
  method?: string;
  url?: string;
  headers?: KeyValueItem[];
  params?: KeyValueItem[];
  pathParams?: KeyValueItem[];
  body?: any;
  validators?: any[];
  variables?: Record<string, string>;
  setupHooks?: string[];
  teardownHooks?: string[];
  extract?: Record<string, string>;
  extractMeta?: Record<string, { source?: "response" | "request"; [k: string]: any }>;
}

/** 行字段 → 请求头/查询参数/路径参数的取值优先级：请求体覆盖，回退接口定义 */
function pickPairList(
  incoming: unknown,
  storedRaw: unknown,
): KeyValueItem[] {
  if (Array.isArray(incoming)) return incoming;
  return parseJson<KeyValueItem[]>(storedRaw, []);
}

/** 解析调试请求体：支持 {type,content}、裸 JSON 与纯字符串。 */
function parseRunBody(raw: unknown) {
  if (raw === undefined || raw === null) return parseInterfaceBody(null);
  if (typeof raw === "object" && !Array.isArray(raw)) {
    const candidate = raw as Record<string, unknown>;
    const type = String(candidate.type || "");
    if (!["none", "json", "text", "form"].includes(type)) {
      if (Object.keys(candidate).length === 0) return parseInterfaceBody("{}");
      return { type: "json" as const, content: JSON.stringify(raw, null, 2) };
    }
    return parseInterfaceBody(JSON.stringify(raw));
  }
  if (typeof raw === "object") return { type: "json" as const, content: JSON.stringify(raw) };
  if (typeof raw !== "string") return parseInterfaceBody(String(raw));

  const trimmed = raw.trim();
  if (!trimmed) return parseInterfaceBody(raw);
  try {
    const parsed = JSON.parse(raw);
    // JSON 字符串本身仍按文本请求体处理；对象/数组交给详情解析器判断结构或 JSON。
    if (typeof parsed === "string") return { type: "text" as const, content: parsed };
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const type = String((parsed as Record<string, unknown>).type || "");
      if (!["none", "json", "text", "form"].includes(type)) return { type: "json" as const, content: JSON.stringify(parsed, null, 2) };
    }
    return parseInterfaceBody(raw);
  } catch {
    return parseInterfaceBody(raw);
  }
}

/** 由接口行 + 请求体构造 runApiTest 的执行定义 */
export function buildRunDefinition(row: Record<string, any>, body: RunBody): ApiTestDefinition {
  // body 只在未传入时回退行定义；显式 none/null 可以清空行定义请求体。
  const rawBody = body.body === undefined ? row.body : body.body;
  const storedBody = parseRunBody(rawBody);
  const bodyType: ApiTestDefinition["bodyType"] = storedBody.type === "none"
    ? "none"
    : storedBody.type === "form"
      ? "form"
      : storedBody.type === "json"
        ? "json"
        : "text";
  const bodyContent = typeof storedBody.content === "string"
    ? storedBody.content
    : storedBody.content && Array.isArray(storedBody.content)
      ? JSON.stringify(storedBody.content)
      : "";
  const extract = {
    ...parseJson<Record<string, string>>(row.extract, {}),
    ...(body.extract && typeof body.extract === "object" ? body.extract : {}),
  };
  const extractMeta = {
    ...parseJson<Record<string, { source?: "response" | "request"; [k: string]: any }>>(row.extract_meta, {}),
    ...(body.extractMeta && typeof body.extractMeta === "object" ? body.extractMeta : {}),
  };
  const validators = Array.isArray(body.validators) ? body.validators : parseJson<any[]>(row.validators, []);

  return {
    name: String(row.name || "接口调试"),
    method: String(body.method || row.method || "GET").toUpperCase(),
    url: String(body.url ?? row.url ?? ""),
    headers: pickPairList(body.headers, row.headers),
    queryParams: pickPairList(body.params, row.params),
    pathParams: pickPairList(body.pathParams, row.path_params),
    bodyType,
    body: bodyContent,
    environmentId: String(body.environmentId || ""),
    variables: {
      ...parseJson<Record<string, string>>(row.variables, {}),
      ...(body.variables && typeof body.variables === "object" ? body.variables : {}),
    },
    assertions: mapValidatorsToAssertions(validators),
    setupHooks: Array.isArray(body.setupHooks) ? body.setupHooks : parseJson<string[]>(row.setup_hooks, []),
    teardownHooks: Array.isArray(body.teardownHooks) ? body.teardownHooks : parseJson<string[]>(row.teardown_hooks, []),
    extractions: Object.entries(extract).map(([variable, path]) => ({ variable, path, scope: "case" })),
    extractMeta,
  };
}

/**
 * AutoTest validators → runner assertions。
 * 兼容两种结构：{eq:[target,expected]}（AutoTest 风格）与 {check,expect,comparator}（httprunner 风格）。
 * 无断言时默认 status_code eq 200。
 */
export function mapValidatorsToAssertions(validators: any[]): ApiAssertion[] {
  const out: ApiAssertion[] = [];
  for (const v of validators || []) {
    if (!v || typeof v !== "object") continue;
    if (Array.isArray(v.eq) && v.eq.length === 2) {
      const [target, expected] = v.eq;
      const t = String(target);
      out.push(
        t === "status_code" || t === "status"
          ? { source: "status", operator: "equals", expected: String(expected) }
          : { source: "json", operator: "equals", target: t, expected: String(expected) },
      );
    } else if (v.check && v.expect && (v.comparator || v.assert)) {
      const t = String(v.check);
      const isStatus = t === "status_code" || t === "status";
      out.push({
        source: isStatus ? "status" : "json",
        operator: mapComparator(v.comparator || v.assert) as ApiAssertion["operator"],
        target: isStatus ? undefined : t,
        expected: String(v.expect),
      });
    }
  }
  if (!out.length) {
    out.push({ source: "status", operator: "equals", expected: "200" });
  }
  return out;
}

/** 比较器映射：httprunner/AutoTest 名称 → 本地 AssertionOperator（含 18 种别名） */
export function mapComparator(comparator: string): string {
  const map: Record<string, string> = {
    eq: "equals", ne: "not_equals", contains: "contains",
    gt: "greater_than", ge: "gte", gte: "gte", lt: "less_than", le: "lte", lte: "lte",
    regex_match: "regex_match", type_match: "type_match",
    startswith: "startswith", endswith: "endswith", str_eq: "str_eq",
    length_equal: "length_equal", length_greater_than: "length_greater_than",
    length_less_than: "length_less_than", length_greater_or_equals: "length_greater_or_equals",
    length_less_or_equals: "length_less_or_equals",
  };
  return map[String(comparator).toLowerCase()] || String(comparator).toLowerCase();
}

/** POST /:id/run — 调试单个接口定义 */
router.post("/:id/run", async (req, res) => {
  const projectId = String(req.query.projectId || req.body?.projectId || "");
  const id = req.params.id;
  const db = getDb();

  const row = db.prepare("SELECT * FROM api_interfaces WHERE id=? AND project_id=?").get(id, projectId) as Record<string, any> | undefined;
  if (!row) { res.status(404).json({ error: "接口定义不存在" }); return; }

  const body = (req.body || {}) as RunBody;
  const definition = buildRunDefinition(row, body);

  try {
    const result: any = await runApiTest(definition);
    res.json({
      status_code: result.status_code ?? null,
      elapsed: result.duration ?? 0,
      response: {
        content: result.response_body ?? "",
        content_size: result.response_size ?? 0,
        headers: parseJson<Record<string, string>>(result.response_headers, {}),
      },
      request: {
        method: definition.method,
        url: result.request_url || result.url || definition.url || "",
        headers: result.request_headers || definition.headers,
        body: result.request_body ?? definition.body,
      },
      validation_results: parseJson<any[]>(result.assertion_results, []),
      extracted_variables: result.extracted_variables || {},
      error_message: result.error_message || "",
      status: result.status,
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "接口调试失败" });
  }
});

export default router;
