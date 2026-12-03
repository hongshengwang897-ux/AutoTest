/**
 * AutoTest 风格接口文档解析器 — 多格式导入
 *
 * 支持来源：swagger/openapi、postman、har、curl、markdown、insomnia、apidoc、
 *          apifox、apipost、yapi、apizza、eolink
 * 解析结果统一为 ImportedInterface（对应 api_interfaces 表字段）。
 */
import type { KeyValueItem } from "./api-test-runner.js";
import { buildConstraintSnapshot } from "./autotest/interface-detail.js";

export interface ImportedInterface {
  name: string;
  description: string;
  method: string;
  url: string;
  headers: KeyValueItem[];
  params: KeyValueItem[];
  pathParams: KeyValueItem[];
  bodyType: "none" | "json" | "text" | "form";
  body: string;
  /** 所属模块名（用于按标签/目录自动建模块） */
  moduleName: string;
  /** 导入文档时固化的参数约束快照（AutoTest constraint_snapshot 语义） */
  constraintSnapshot?: unknown;
}

export type ImportSourceType =
  | "swagger" | "postman" | "curl" | "markdown" | "har" | "insomnia" | "apidoc"
  | "apifox" | "apipost" | "yapi" | "apizza" | "eolink";

let seq = 0;
const kvId = () => `imp-kv-${Date.now()}-${++seq}`;

function kv(key: string, value: string, enabled = true): KeyValueItem {
  return { id: kvId(), key, value, enabled };
}

function toKv(items: any): KeyValueItem[] {
  if (!Array.isArray(items)) return [];
  return items
    .filter((item) => item && (item.key ?? item.name) !== undefined)
    .map((item) => {
      const key = String(item.key ?? item.name ?? "").trim();
      if (!key) return null;
      const raw = item.value;
      const value = raw && typeof raw === "object" ? String(raw.value ?? "") : String(raw ?? "");
      return kv(key, value, item.enabled !== false && item.disabled !== true);
    })
    .filter(Boolean) as KeyValueItem[];
}

/** 从 url 中拆出 query 参数 */
export function splitQuery(url: string): { path: string; params: KeyValueItem[] } {
  const idx = url.indexOf("?");
  if (idx < 0) return { path: url, params: [] };
  const path = url.slice(0, idx);
  const query = url.slice(idx + 1);
  const params = query
    .split("&")
    .filter(Boolean)
    .map((pair) => {
      const eq = pair.indexOf("=");
      const key = eq < 0 ? pair : pair.slice(0, eq);
      const value = eq < 0 ? "" : pair.slice(eq + 1);
      return kv(decodeURIComponent(key), decodeURIComponent(value));
    });
  return { path, params };
}

/** 去除接口域名，只保留路径（AutoTest strip_base_url 开关） */
export function stripBaseUrl(url: string): string {
  if (!/^https?:\/\//i.test(url)) return url;
  try {
    const u = new URL(url);
    return `${u.pathname}${u.search}${u.hash}`;
  } catch {
    return url.replace(/^https?:\/\/[^/]+/i, "");
  }
}

function emptyInterface(): ImportedInterface {
  return {
    name: "", description: "", method: "GET", url: "",
    headers: [], params: [], pathParams: [],
    bodyType: "none", body: "", moduleName: "",
  };
}

// ── cURL ──

export function parseCurlCommand(text: string): ImportedInterface[] {
  const raw = String(text || "").trim();
  if (!raw) return [];
  // 去掉换行续行符与前导 curl
  const cmd = raw.replace(/\\\r?\n/g, " ").replace(/^curl\s+/i, "");

  const item = emptyInterface();
  item.name = "cURL 导入接口";

  // 方法
  const methodMatch = cmd.match(/(?:^|\s)(?:-X|--request)\s+"?([A-Za-z]+)"?/i);
  if (methodMatch) item.method = methodMatch[1].toUpperCase();

  // URL（引号或裸串）
  const urlMatch = cmd.match(/(?:^|\s)"([^"]+)"|(?:^|\s)'([^']+)'|(?:^|\s)(https?:\/\/[^\s"']+)/i);
  if (urlMatch) {
    const url = urlMatch[1] || urlMatch[2] || urlMatch[3] || "";
    const { path, params } = splitQuery(url);
    item.url = path;
    item.params = params;
  }

  // headers：-H 'Key: Value' 或 -H "Key: Value" 或 -H Key:Value
  const headers: KeyValueItem[] = [];
  const headerRe = /(?:-H|--header)\s+(?:"([^"]*)"|'([^']*)'|([^\s]+))/g;
  let hm: RegExpExecArray | null;
  while ((hm = headerRe.exec(cmd))) {
    const raw2 = hm[1] ?? hm[2] ?? hm[3] ?? "";
    const sep = raw2.indexOf(":");
    if (sep < 0) continue;
    const key = raw2.slice(0, sep).trim();
    if (!key) continue;
    headers.push(kv(key, raw2.slice(sep + 1).trim()));
  }
  item.headers = headers;

  // body
  const bodyMatch = cmd.match(/(?:-d|--data(?:-raw|-binary)?)\s+('(?:[^']*)'|"(?:[^"]*)"|[^\s]+)/i);
  if (bodyMatch) {
    let body = bodyMatch[1];
    if (/^'.*'$/.test(body) || /^".*"$/.test(body)) body = body.slice(1, -1);
    item.body = body;
    item.bodyType = /json/i.test(cmd) || body.trim().startsWith("{") || body.trim().startsWith("[") ? "json" : "text";
    if (!methodMatch) item.method = "POST";
  }

  // cURL 常见 data url 形式
  if (/--data-urlencode/.test(cmd) && !item.body) {
    item.bodyType = "form";
    const pairs: KeyValueItem[] = [];
    const re = /--data-urlencode\s+'?([^=']+)=([^'&\s]*)'?/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(cmd))) pairs.push(kv(m[1], m[2]));
    item.headers = item.headers;
    item.body = JSON.stringify(pairs.map((p) => ({ key: p.key, value: p.value })));
  }

  if (!item.url) return [];
  return [item];
}

// ── Swagger / OpenAPI ──

/** 解析服务基址：OpenAPI3 用 servers[0].url；Swagger2 用 host + basePath */
function resolveSwaggerBaseUrl(doc: any): string {
  const server0 = Array.isArray(doc.servers) ? doc.servers[0] : null;
  let baseUrl = String(server0?.url || "");
  if (!baseUrl && (doc.host || doc.basePath)) {
    const scheme = Array.isArray(doc.schemes) && doc.schemes.length ? doc.schemes[0] : "https";
    baseUrl = `${scheme}://${doc.host}${doc.basePath || ""}`;
  }
  return baseUrl.replace(/\/+$/, "");
}

/** 把 parameters 按 in 位置分发到 pathParams/params/headers，返回 pathParams */
function applySwaggerParameters(
  item: ImportedInterface,
  parameters: any[],
): KeyValueItem[] {
  const pathParams: KeyValueItem[] = [];
  for (const p of parameters) {
    if (!p || !p.name) continue;
    const where = String(p.in || "query");
    const value = p.example ?? p.schema?.example ?? p.schema?.default ?? "";
    if (where === "path") pathParams.push(kv(String(p.name), String(value ?? "")));
    else if (where === "query") item.params.push(kv(String(p.name), String(value ?? "")));
    else if (where === "header") item.headers.push(kv(String(p.name), String(value ?? "")));
  }
  return pathParams;
}

/** 解析请求体：优先 OpenAPI3 requestBody.content，回退 Swagger2 body 参数 */
function applySwaggerRequestBody(
  item: ImportedInterface,
  op: any,
  parameters: any[],
): void {
  // requestBody（OpenAPI3）
  const content = op.requestBody?.content;
  if (content && typeof content === "object") {
    const jsonSchema = content["application/json"];
    if (jsonSchema) {
      item.bodyType = "json";
      item.body = JSON.stringify(buildExample(jsonSchema.schema), null, 2);
    } else {
      const first = Object.values(content)[0] as any;
      if (first) {
        item.bodyType = /x-www-form-urlencoded/i.test(first.mimeType || "") ? "form" : "text";
        item.body = String(buildExample(first.schema) ?? "");
      }
    }
  }
  // Swagger2 body param
  if (!item.body) {
    const bodyParam = parameters.find((p: any) => p?.in === "body");
    if (bodyParam) {
      item.bodyType = "json";
      item.body = JSON.stringify(buildExample(bodyParam.schema), null, 2);
    }
  }
}

/** 导入时固化参数约束快照（供详情页「预览」只读展示）；失败不影响导入 */
function attachConstraintSnapshot(
  item: ImportedInterface,
  doc: any,
  op: any,
  method: string,
  path: string,
): void {
  try {
    item.constraintSnapshot = buildConstraintSnapshot({
      method,
      path,
      operation: op,
      documentFormat: String(doc.openapi ? "openapi" : "swagger"),
      documentVersion: String(doc.openapi || doc.swagger || ""),
      documentName: String(doc.info?.title || ""),
    });
  } catch { /* 快照失败不影响导入 */ }
}

/** 解析单个 operation → 填充 ImportedInterface */
function parseSwaggerOperation(
  item: ImportedInterface,
  doc: any,
  op: any,
  method: string,
  path: string,
  sharedParams: any[],
  baseUrl: string,
): void {
  item.method = method.toUpperCase();
  item.name = String(op.summary || op.operationId || `${method.toUpperCase()} ${path}`);
  item.description = String(op.description || "");
  item.moduleName = Array.isArray(op.tags) && op.tags.length ? String(op.tags[0]) : "";

  const { path: cleanPath, params: urlParams } = splitQuery(path);
  // 相对路径补全基址（保留 servers 域名，便于导出完整地址与创建环境）
  item.url = baseUrl && cleanPath.startsWith("/") ? `${baseUrl}${cleanPath}` : cleanPath;
  item.params = urlParams;

  const parameters = [...sharedParams, ...(Array.isArray(op.parameters) ? op.parameters : [])];
  item.pathParams = applySwaggerParameters(item, parameters);

  applySwaggerRequestBody(item, op, parameters);
  attachConstraintSnapshot(item, doc, op, method, path);
}

export function parseSwaggerDocument(doc: any): ImportedInterface[] {
  if (!doc || typeof doc !== "object") return [];
  const paths = doc.paths;
  if (!paths || typeof paths !== "object") return [];

  const baseUrl = resolveSwaggerBaseUrl(doc);
  const result: ImportedInterface[] = [];
  const methods = ["get", "post", "put", "patch", "delete", "head", "options"];

  for (const [path, rawOps] of Object.entries(paths)) {
    if (!rawOps || typeof rawOps !== "object") continue;
    const ops = rawOps as Record<string, any>;
    // path 级参数
    const sharedParams = Array.isArray(ops.parameters) ? ops.parameters : [];

    for (const method of methods) {
      const op = ops[method];
      if (!op || typeof op !== "object") continue;
      const item = emptyInterface();
      parseSwaggerOperation(item, doc, op, method, path, sharedParams, baseUrl);
      result.push(item);
    }
  }
  return result;
}

/** 由 schema 生成示例值 */
function buildExample(schema: any): any {
  if (!schema) return null;
  if (schema.example !== undefined) return schema.example;
  if (schema.default !== undefined) return schema.default;
  if (schema.enum) return schema.enum[0];
  switch (schema.type) {
    case "object": {
      const out: Record<string, any> = {};
      for (const [k, v] of Object.entries(schema.properties || {})) out[k] = buildExample(v);
      return out;
    }
    case "array": return [buildExample(schema.items)];
    case "integer": return 0;
    case "number": return 0;
    case "boolean": return true;
    case "string": return schema.format === "date-time" ? new Date(0).toISOString() : "string";
    default: return null;
  }
}

// ── HAR ──

export function parseHarDocument(doc: any): ImportedInterface[] {
  const entries = doc?.log?.entries;
  if (!Array.isArray(entries)) return [];
  const result: ImportedInterface[] = [];
  for (const entry of entries) {
    const req = entry?.request;
    if (!req) continue;
    const item = emptyInterface();
    item.method = String(req.method || "GET").toUpperCase();
    item.name = String(req.url || "HAR 导入接口");
    const { path, params } = splitQuery(String(req.url || ""));
    item.url = path;
    item.params = Array.isArray(req.queryString) && req.queryString.length
      ? toKv(req.queryString)
      : params;
    item.headers = toKv(req.headers);
    if (req.postData) {
      item.body = String(req.postData.text ?? "");
      const mime = String(req.postData.mimeType || "");
      item.bodyType = /json/i.test(mime) ? "json" : /form/i.test(mime) ? "form" : "text";
    }
    result.push(item);
  }
  return result;
}

// ── Postman ──

export function parsePostmanCollectionDoc(doc: any): ImportedInterface[] {
  if (!doc || typeof doc !== "object") return [];
  const rootName = String(doc.info?.name || "Postman 导入");
  const result: ImportedInterface[] = [];

  const walk = (items: any[], moduleName: string) => {
    if (!Array.isArray(items)) return;
    for (const entry of items) {
      if (!entry) continue;
      if (Array.isArray(entry.item)) {
        walk(entry.item, String(entry.name || moduleName));
        continue;
      }
      const req = entry.request;
      if (!req) continue;
      const item = emptyInterface();
      item.method = String(req.method || "GET").toUpperCase();
      item.name = String(entry.name || "未命名接口");
      item.description = typeof req.description === "string" ? req.description : String(req.description?.content || "");
      item.moduleName = moduleName;

      let url = "";
      if (typeof req.url === "string") url = req.url;
      else if (req.url?.raw) url = String(req.url.raw);
      else if (req.url?.path) url = Array.isArray(req.url.path) ? req.url.path.join("/") : String(req.url.path);
      const { path, params } = splitQuery(url);
      item.url = path;
      item.params = req.url?.query ? toKv(req.url.query) : params;

      item.headers = toKv(req.header);

      const body = req.body;
      if (body) {
        const mode = String(body.mode || "raw");
        if (mode === "raw") { item.bodyType = "json"; item.body = String(body.raw ?? ""); }
        else if (mode === "urlencoded" || mode === "formdata") {
          item.bodyType = "form";
          item.body = JSON.stringify(toKv(body.urlencoded || body.formdata).map((x) => ({ key: x.key, value: x.value })));
        } else if (body.graphql?.query) {
          item.bodyType = "json";
          item.body = JSON.stringify({ query: body.graphql.query, variables: body.graphql.variables }, null, 2);
        }
      }
      result.push(item);
    }
  };

  walk(doc.item, rootName);
  return result;
}

// ── Markdown ──

export function parseMarkdownApiDoc(markdown: string): ImportedInterface[] {
  const text = String(markdown || "");
  if (!text.trim()) return [];
  const result: ImportedInterface[] = [];
  // 匹配标题行中的 方法 + 路径
  const headingRe = /^#{1,6}\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\S+)\s*$/gim;
  const matches: Array<{ method: string; url: string; start: number; end: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = headingRe.exec(text))) {
    matches.push({ method: m[1].toUpperCase(), url: m[2], start: m.index, end: m.index + m[0].length });
  }
  for (let i = 0; i < matches.length; i += 1) {
    const cur = matches[i];
    const next = matches[i + 1];
    const desc = text.slice(cur.end, next ? next.start : text.length).trim();
    const item = emptyInterface();
    item.method = cur.method;
    const { path, params } = splitQuery(cur.url);
    item.url = path;
    item.params = params;
    item.name = firstLine(desc) || `${cur.method} ${cur.url}`;
    item.description = desc;
    result.push(item);
  }
  return result;
}

function firstLine(text: string): string {
  return String(text || "").split("\n").map((s) => s.trim()).find(Boolean) || "";
}

// ── Insomnia ──

export function parseInsomniaDocument(doc: any): ImportedInterface[] {
  const resources = doc?.resources;
  if (!Array.isArray(resources)) return [];
  const result: ImportedInterface[] = [];

  const walk = (items: any[], moduleName: string) => {
    if (!Array.isArray(items)) return;
    for (const res of items) {
      if (!res) continue;
      if (Array.isArray(res.resources)) { walk(res.resources, String(res.name || moduleName)); continue; }
      const req = res.request;
      if (!req) continue;
      const item = emptyInterface();
      item.method = String(req.method || "GET").toUpperCase();
      item.name = String(res.name || "Insomnia 导入接口");
      item.moduleName = moduleName;
      const url = typeof req.url === "string" ? req.url : String(req.url?.raw || "");
      const { path, params } = splitQuery(url);
      item.url = path;
      item.params = params;
      item.headers = toKv(req.headers);
      if (req.body?.text) {
        item.body = String(req.body.text);
        item.bodyType = /json/i.test(String(req.body.mimeType || "")) ? "json" : "text";
      }
      result.push(item);
    }
  };
  walk(resources, String(doc.name || "Insomnia 导入"));
  return result;
}

// ── ApiDoc ──

export function parseApiDocDocument(doc: any): ImportedInterface[] {
  // ApiDoc 格式：{ name, version, apis: [{ name, items: [{ title, url, method, params }] }] }
  const apis = doc?.apis;
  if (!Array.isArray(apis)) return [];
  const result: ImportedInterface[] = [];
  for (const api of apis) {
    const moduleName = String(api?.name || "ApiDoc 导入");
    for (const entry of api?.items || []) {
      if (!entry) continue;
      const item = emptyInterface();
      item.method = String(entry.method || "GET").toUpperCase();
      item.url = String(entry.url || "");
      item.name = String(entry.title || entry.name || `${item.method} ${item.url}`);
      item.description = String(entry.description || "");
      item.moduleName = moduleName;
      result.push(item);
    }
  }
  return result;
}

// ── Apifox / Apipost / YApi / Apizza / Eolink（均为 OpenAPI 衍生或自有导出格式） ──

export function parseOpenApiDerivative(doc: any, fallbackModule: string): ImportedInterface[] {
  // Apifox / Apipost / Eolink 的导出多基于 OpenAPI → 复用 swagger 解析
  if (doc && typeof doc === "object" && doc.paths) {
    return parseSwaggerDocument(doc).map((i) => ({ ...i, moduleName: i.moduleName || fallbackModule }));
  }
  // YApi 格式：{ list: [{ name, apis: [{ name, method, path, req_query, req_headers, req_body_type, req_body_other }] }] }
  if (doc && Array.isArray(doc.list)) {
    const result: ImportedInterface[] = [];
    for (const group of doc.list) {
      const moduleName = String(group?.name || fallbackModule);
      for (const api of group?.apis || []) {
        if (!api) continue;
        const item = emptyInterface();
        item.method = String(api.method || "GET").toUpperCase();
        item.url = String(api.path || "");
        item.name = String(api.name || `${item.method} ${item.url}`);
        item.description = String(api.desc || "");
        item.moduleName = moduleName;
        item.params = toKv(api.req_query);
        item.headers = toKv(api.req_headers);
        const bodyType = String(api.req_body_type || "");
        if (bodyType === "json") { item.bodyType = "json"; item.body = String(api.req_body_other || ""); }
        else if (bodyType === "form") { item.bodyType = "form"; item.body = String(api.req_body_other || ""); }
        result.push(item);
      }
    }
    return result;
  }
  // Apizza 格式：{ _type: "export", info: { name }, data: { _postman_previewlanguage } ... } 或 apifox 简化格式
  if (doc && Array.isArray(doc.apis)) {
    return parseApiDocDocument(doc).map((i) => ({ ...i, moduleName: i.moduleName || fallbackModule }));
  }
  return [];
}

// ── 格式探测 ──

export function detectImportType(content: string): ImportSourceType | null {
  const text = String(content || "").trim();
  if (!text) return null;
  if (/^curl\s/i.test(text)) return "curl";
  if (text.startsWith("{") || text.startsWith("[")) {
    try {
      const doc = JSON.parse(text);
      if (doc?.openapi || doc?.swagger) return "swagger";
      if (doc?.log?.entries) return "har";
      if (doc?._type === "export" && Array.isArray(doc.resources)) return "insomnia";
      if (doc?.info?.schema?.startsWith?.("https://apidoc.tools")) return "apidoc";
      if (doc?.info?.name && Array.isArray(doc.item)) return "postman";
      if (doc?.list && Array.isArray(doc.list)) return "yapi";
      if (doc?.apis && Array.isArray(doc.apis)) return "apidoc";
      if (doc?.data || doc?._id) return "apifox";
      if (Array.isArray(doc)) return "postman";
    } catch { /* 非 JSON */ }
    return null;
  }
  if (/^#{1,6}\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+\S+/im.test(text)) return "markdown";
  return null;
}

/** 统一入口：按来源类型解析文档内容 */
export function parseApiDocument(content: string, sourceType: ImportSourceType): ImportedInterface[] {
  const text = String(content || "").trim();
  if (!text) return [];
  if (sourceType === "curl") return parseCurlCommand(text);
  if (sourceType === "markdown") return parseMarkdownApiDoc(text);

  let doc: any;
  try { doc = JSON.parse(text); } catch { return []; }

  switch (sourceType) {
    case "swagger": return parseSwaggerDocument(doc);
    case "postman": return parsePostmanCollectionDoc(doc);
    case "har": return parseHarDocument(doc);
    case "insomnia": return parseInsomniaDocument(doc);
    case "apidoc": return parseApiDocDocument(doc);
    case "apifox":
    case "apipost":
    case "yapi":
    case "apizza":
    case "eolink":
      return parseOpenApiDerivative(doc, sourceType);
    default: return [];
  }
}
