/**
 * WHartTest 风格接口详情 — 纯函数辅助
 *
 * - parseInterfaceBody：把 api_interfaces.body 解析为 { type, content }
 * - buildConstraintSnapshot：导入时从 OpenAPI operation 固化参数约束（只读预览数据源）
 */
export interface StructuredBody {
  type: "none" | "json" | "text" | "form";
  content: string | Array<{ key: string; value: string }> | null;
}

/** 解析接口 body 字段 */
export function parseInterfaceBody(raw: string | undefined | null): StructuredBody {
  if (!raw || !String(raw).trim()) return { type: "none", content: null };
  let parsed: any;
  try { parsed = JSON.parse(String(raw)); } catch { return { type: "text", content: String(raw) }; }
  if (parsed === null || parsed === undefined) return { type: "none", content: null };
  // 空对象视为无内容
  if (typeof parsed === "object" && !Array.isArray(parsed) && Object.keys(parsed).length === 0) {
    return { type: "none", content: null };
  }
  if (typeof parsed === "object" && !Array.isArray(parsed) && "type" in parsed) {
    const type = String((parsed as any).type || "none");
    const content = (parsed as any).content ?? null;
    if (type === "none") return { type: "none", content: null };
    if (type === "form" && Array.isArray(content)) {
      return { type: "form", content: content.map((x: any) => ({ key: String(x?.key ?? ""), value: String(x?.value ?? "") })) };
    }
    return { type: type as StructuredBody["type"], content: content === null ? "" : typeof content === "string" ? content : JSON.stringify(content, null, 2) };
  }
  // 裸对象视为 JSON
  return { type: "json", content: JSON.stringify(parsed, null, 2) };
}

export interface ConstraintParam {
  name: string;
  type: string;
  required: boolean;
  description?: string;
  example?: string;
}

export interface ConstraintSnapshot {
  matched: boolean;
  document_format: string;
  document_version: string;
  document_name: string;
  constraints: {
    params: { path: ConstraintParam[]; query: ConstraintParam[]; header: ConstraintParam[] };
    body_fields: Array<{ name: string; type: string; required: boolean }>;
    body_required: boolean;
    response: { status: string; description?: string } | null;
    notes: string[];
  };
  updated_at: string;
}

function paramType(schema: any): string {
  if (!schema) return "string";
  if (schema.type) return String(schema.type);
  if (schema.$ref) return String(schema.$ref).split("/").pop() || "object";
  return "string";
}

function collectBodyFields(schema: any, prefix = "", depth = 0): Array<{ name: string; type: string; required: boolean }> {
  if (!schema || depth > 3) return [];
  const fields: Array<{ name: string; type: string; required: boolean }> = [];
  const requiredList: string[] = Array.isArray(schema.required) ? schema.required : [];
  for (const [name, prop] of Object.entries(schema.properties || {})) {
    const propSchema = prop as any;
    const fieldName = prefix ? `${prefix}.${name}` : name;
    fields.push({ name: fieldName, type: paramType(propSchema), required: requiredList.includes(name) });
    if (propSchema?.type === "object" && propSchema.properties) {
      fields.push(...collectBodyFields(propSchema, fieldName, depth + 1));
    }
  }
  return fields;
}

/**
 * 从 OpenAPI/Swagger operation 构建约束快照。
 * 与 WHartTest ApiInterfaceConstraint 语义一致：导入文档时固化，之后只读展示。
 */
export function buildConstraintSnapshot(input: {
  method: string;
  path: string;
  operation: any;
  documentFormat: string;
  documentVersion?: string;
  documentName?: string;
}): ConstraintSnapshot {
  const op = input.operation || {};
  const parameters = Array.isArray(op.parameters) ? op.parameters : [];
  const toParam = (p: any): ConstraintParam => ({
    name: String(p?.name ?? ""),
    type: paramType(p?.schema || p),
    required: Boolean(p?.required),
    description: p?.description ? String(p.description) : undefined,
    example: p?.example !== undefined ? String(p.example) : undefined,
  });

  const pathParams = parameters.filter((p: any) => p?.in === "path").map(toParam);
  const queryParams = parameters.filter((p: any) => p?.in === "query").map(toParam);
  const headerParams = parameters.filter((p: any) => p?.in === "header").map(toParam);

  let bodyFields: Array<{ name: string; type: string; required: boolean }> = [];
  let bodyRequired = false;
  const content = op.requestBody?.content;
  if (content && typeof content === "object") {
    const jsonSchema = (content as any)["application/json"];
    if (jsonSchema) {
      bodyRequired = Boolean(op.requestBody?.required);
      bodyFields = collectBodyFields(jsonSchema.schema);
    }
  }

  const responses = op.responses || {};
  const firstStatus = Object.keys(responses)[0] || "";
  const response = firstStatus
    ? { status: firstStatus, description: responses[firstStatus]?.description ? String(responses[firstStatus].description) : undefined }
    : null;

  const notes: string[] = [];
  if (!pathParams.length && /\{/.test(input.path || "")) notes.push("路径含占位符但文档未声明 path 参数");
  if (!bodyFields.length && content) notes.push("请求体结构未知（文档未提供 schema）");

  return {
    matched: true,
    document_format: input.documentFormat,
    document_version: input.documentVersion || "",
    document_name: input.documentName || "",
    constraints: {
      params: { path: pathParams, query: queryParams, header: headerParams },
      body_fields: bodyFields,
      body_required: bodyRequired,
      response,
      notes,
    },
    updated_at: new Date().toISOString(),
  };
}
