/**
 * WHartTest 风格接口文档导出器
 *
 * 支持格式：json（OpenAPI）、yaml（OpenAPI）、apifox、apipost、yapi
 */
import type { ImportedInterface } from "./api-doc-parsers.js";

interface ExportInterface {
  name: string;
  description: string;
  method: string;
  url: string;
  headers: Array<{ key: string; value: string; enabled?: boolean }>;
  params: Array<{ key: string; value: string; enabled?: boolean }>;
  pathParams: Array<{ key: string; value: string; enabled?: boolean }>;
  bodyType: "none" | "json" | "text" | "form";
  body: string;
  moduleName: string;
}

const HTTP_METHODS = ["get", "post", "put", "patch", "delete", "head", "options"];

function kvList(items: Array<{ key: string; value: string; enabled?: boolean }> | undefined) {
  return (items || [])
    .filter((x) => x && x.key && x.enabled !== false)
    .map((x) => ({ key: x.key, value: x.value }));
}

/** 构造 OpenAPI 3.0 文档（按接口 URL 聚合 path，多方法合并） */
export function buildOpenApiDocument(interfaces: ExportInterface[], title = "WHartTest API") {
  const paths: Record<string, Record<string, any>> = {};

  for (const item of interfaces) {
    const method = item.method.toLowerCase();
    if (!HTTP_METHODS.includes(method)) continue;
    const path = item.url || "/";
    if (!paths[path]) paths[path] = {};

    const parameters: any[] = [];
    for (const p of kvList(item.pathParams)) {
      parameters.push({ name: p.key, in: "path", required: true, schema: { type: "string" } });
    }
    for (const p of kvList(item.params)) {
      parameters.push({ name: p.key, in: "query", required: false, schema: { type: "string" } });
    }
    for (const h of kvList(item.headers)) {
      parameters.push({ name: h.key, in: "header", required: false, schema: { type: "string" } });
    }

    const operation: Record<string, any> = {
      summary: item.name || `${item.method} ${item.url}`,
      description: item.description || "",
      tags: item.moduleName ? [item.moduleName] : [],
    };
    if (parameters.length) operation.parameters = parameters;

    if (item.bodyType !== "none" && item.body) {
      const mediaType = item.bodyType === "json" ? "application/json"
        : item.bodyType === "form" ? "application/x-www-form-urlencoded"
        : "text/plain";
      operation.requestBody = {
        content: {
          [mediaType]: {
            schema: item.bodyType === "json"
              ? { type: "object" }
              : { type: "string" },
            example: item.bodyType === "json" ? safeJson(item.body) : item.body,
          },
        },
      };
    }

    paths[path][method] = operation;
  }

  return {
    openapi: "3.0.0",
    info: { title, version: "1.0.0", description: "由 WHartTest 接口自动化导出" },
    tags: [...new Set(interfaces.map((i) => i.moduleName).filter(Boolean))].map((name) => ({ name })),
    paths,
    components: { schemas: {} },
  };
}

function safeJson(text: string): any {
  try { return JSON.parse(text); } catch { return {}; }
}

/** 构造 Postman Collection v2.1 */
export function buildPostmanCollection(interfaces: ExportInterface[], name = "WHartTest API") {
  const byModule = new Map<string, ExportInterface[]>();
  for (const item of interfaces) {
    const key = item.moduleName || "默认分组";
    const list = byModule.get(key) || [];
    list.push(item);
    byModule.set(key, list);
  }

  const item = [
    ...[...byModule.entries()].map(([moduleName, list]) => ({
      name: moduleName,
      item: list.map((i) => ({
        name: i.name || `${i.method} ${i.url}`,
        request: {
          method: i.method,
          header: kvList(i.headers).map((h) => ({ key: h.key, value: h.value })),
          url: {
            raw: i.url,
            path: i.url.split("?")[0].split("/").filter(Boolean),
            query: kvList(i.params).map((p) => ({ key: p.key, value: p.value })),
          },
          body: i.bodyType === "none" || !i.body ? undefined : {
            mode: i.bodyType === "form" ? "urlencoded" : "raw",
            raw: i.bodyType === "form" ? undefined : i.body,
            urlencoded: i.bodyType === "form" ? kvList(i.headers).map((h) => ({ key: h.key, value: h.value })) : undefined,
          },
          description: i.description || undefined,
        },
        response: [],
      })),
    })),
  ];

  return {
    info: { name, schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json" },
    item,
    variable: [],
  };
}

/** 构造 YApi 格式 */
export function buildYApiDocument(interfaces: ExportInterface[]) {
  const byModule = new Map<string, ExportInterface[]>();
  for (const item of interfaces) {
    const key = item.moduleName || "默认分组";
    const list = byModule.get(key) || [];
    list.push(item);
    byModule.set(key, list);
  }
  return {
    name: "WHartTest API",
    list: [...byModule.entries()].map(([moduleName, list]) => ({
      name: moduleName,
      apis: list.map((i) => ({
        name: i.name || `${i.method} ${i.url}`,
        method: i.method.toUpperCase(),
        path: i.url,
        desc: i.description || "",
        req_query: kvList(i.params).map((p) => ({ name: p.key, example: p.value, desc: "" })),
        req_headers: kvList(i.headers).map((h) => ({ name: h.key, example: h.value, desc: "" })),
        req_body_type: i.bodyType === "json" ? "json" : i.bodyType === "form" ? "form" : "none",
        req_body_other: i.bodyType === "json" ? i.body : "",
      })),
    })),
  };
}

/** 构造 Apifox 格式（OpenAPI + x-apifox 标记） */
export function buildApifoxDocument(interfaces: ExportInterface[]) {
  const doc = buildOpenApiDocument(interfaces) as any;
  doc["x-apifox"] = { version: "2.0.0", source: "wharttest" };
  return doc;
}

/** 构造 Apipost 格式（OpenAPI + x-apipost 标记） */
export function buildApipostDocument(interfaces: ExportInterface[]) {
  const doc = buildOpenApiDocument(interfaces) as any;
  doc["x-apipost"] = { version: "1.0.0", source: "wharttest" };
  return doc;
}

/** 极简 YAML 序列化（无需外部依赖） */
export function toYaml(value: any, indent = 0): string {
  const pad = "  ".repeat(indent);
  if (value === null || value === undefined) return "null";
  if (typeof value !== "object") {
    if (typeof value === "string" && /[:#\n]/.test(value)) return JSON.stringify(value);
    return String(value);
  }
  if (Array.isArray(value)) {
    if (!value.length) return "[]";
    return value.map((item) => {
      if (item && typeof item === "object" && !Array.isArray(item)) {
        const entries = Object.entries(item).filter(([, v]) => v !== undefined);
        if (!entries.length) return `${pad}- {}`;
        const [firstKey, firstValue] = entries[0];
        const rest = entries.slice(1);
        const inline = (firstValue && typeof firstValue === "object")
          ? ""
          : ` ${toYaml(firstValue, indent + 1)}`;
        const head = `${pad}- ${firstKey}:${inline}`;
        if (!rest.length) return head;
        const tail = toYaml(Object.fromEntries(rest), indent + 1);
        return `${head}\n${tail}`;
      }
      if (Array.isArray(item)) {
        return `${pad}-\n${toYaml(item, indent + 1)}`;
      }
      return `${pad}- ${toYaml(item, indent + 1)}`;
    }).join("\n");
  }
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  if (!entries.length) return "{}";
  return entries.map(([k, v]) => {
    if (v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length) {
      return `${pad}${k}:\n${toYaml(v, indent + 1)}`;
    }
    if (Array.isArray(v) && v.length) {
      return `${pad}${k}:\n${toYaml(v, indent + 1)}`;
    }
    return `${pad}${k}: ${toYaml(v, indent + 1)}`;
  }).join("\n");
}

export type ExportFormat = "json" | "yaml" | "apifox" | "apipost" | "yapi";

export function defaultExportFilename(format: ExportFormat): string {
  if (format === "yaml") return "openapi.yaml";
  if (format === "json") return "openapi.json";
  return `${format}.json`;
}

/** 按格式导出，返回 { content, filename, contentType } */
export function exportApiDocument(interfaces: ExportInterface[], format: ExportFormat): { content: string; filename: string; contentType: string } {
  switch (format) {
    case "yaml":
      return { content: toYaml(buildOpenApiDocument(interfaces)), filename: defaultExportFilename(format), contentType: "text/yaml; charset=utf-8" };
    case "apifox":
      return { content: JSON.stringify(buildApifoxDocument(interfaces), null, 2), filename: defaultExportFilename(format), contentType: "application/json; charset=utf-8" };
    case "apipost":
      return { content: JSON.stringify(buildApipostDocument(interfaces), null, 2), filename: defaultExportFilename(format), contentType: "application/json; charset=utf-8" };
    case "yapi":
      return { content: JSON.stringify(buildYApiDocument(interfaces), null, 2), filename: defaultExportFilename(format), contentType: "application/json; charset=utf-8" };
    case "json":
    default:
      return { content: JSON.stringify(buildOpenApiDocument(interfaces), null, 2), filename: defaultExportFilename(format), contentType: "application/json; charset=utf-8" };
  }
}
