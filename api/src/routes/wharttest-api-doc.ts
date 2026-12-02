/**
 * WHartTest 风格接口文档导入 / 导出路由
 *
 * 导入：POST /interfaces/import（multipart 文件 或 JSON 文本：swagger-url / curl）
 *       支持 strip_base_url（去除接口域名）、create_environments（创建环境配置）
 * 导出：GET /interfaces/export?export_format=json|yaml|apifox|apipost|yapi
 */
import { Router } from "express";
import { createId, now } from "../data/db-util.js";
import { all, getDb, insert, update } from "../data/db.js";
import { parseApiDocument, stripBaseUrl, detectImportType, type ImportSourceType } from "../api-doc-parsers.js";
import { exportApiDocument, type ExportFormat } from "../api-doc-exporters.js";

const router = Router();

const pid = (req: any) => String(req.query.projectId || req.body?.projectId || "");

/** 规范化接口定义（写入 api_interfaces 表） */
function toInterfaceRow(projectId: string, item: any, moduleId: string, opts: { stripBase: boolean }) {
  const url = opts.stripBase ? stripBaseUrl(String(item.url || "")) : String(item.url || "");
  return {
    project_id: projectId,
    module_id: moduleId,
    name: String(item.name || "未命名接口"),
    type: "http",
    method: String(item.method || "GET").toUpperCase(),
    url,
    headers: JSON.stringify(item.headers || []),
    params: JSON.stringify(item.params || []),
    path_params: JSON.stringify(item.pathParams || []),
    body: JSON.stringify(item.body ? (item.bodyType === "json" ? item.body : { type: item.bodyType, content: item.body }) : {}),
    sql_method: "",
    sql: "",
    sql_params: "[]",
    sql_size: 0,
    status: "自测中",
    constraints: JSON.stringify(item.constraintSnapshot || {}),
    file_ids: "[]",
    created_at: now(),
    updated_at: now(),
  };
}

/** 按模块名查找或创建模块（同名模块复用） */
function ensureModule(projectId: string, moduleName: string): string {
  const name = String(moduleName || "").trim();
  if (!name) return "";
  const existing = all("api_modules").find((m) => String(m.project_id) === projectId && String(m.name) === name);
  if (existing) return String(existing.id);
  const id = createId();
  insert("api_modules", {
    id, project_id: projectId, name, parent_id: "", level: 1,
    sort_order: all("api_modules").length + 1, description: "",
    created_at: now(), updated_at: now(),
  });
  return id;
}

/** 依据域名创建环境配置（同一域名仅创建一次） */
function ensureEnvironmentForUrl(projectId: string, url: string): any | null {
  if (!/^https?:\/\//i.test(url)) return null;
  try {
    const u = new URL(url);
    const envName = u.host;
    const existing = all("environments").find((e) => String(e.name) === envName);
    if (existing) return existing;
    const id = createId();
    const row = {
      id, name: envName, url: `${u.protocol}//${u.host}`, type: "dev", scope: "api",
      variables: JSON.stringify({}), accounts: JSON.stringify([]), status: "online",
    };
    insert("environments", row);
    return row;
  } catch { return null; }
}

/** 导入主流程 */
function importInterfaces(
  projectId: string,
  content: string,
  sourceType: ImportSourceType,
  opts: { stripBase: boolean; createEnvironments: boolean }
) {
  const parsed = parseApiDocument(content, sourceType);
  if (!parsed.length) {
    return { created_count: 0, updated_count: 0, skipped_count: 0, imported_ids: [], module_count: 0, created_environments: [], format: sourceType };
  }

  // 现有接口用于「同名同方法同 URL」判定更新还是新增
  const existing = all("api_interfaces").filter((i) => String(i.project_id) === projectId);
  const createdEnvironments: any[] = [];
  const seenModules = new Set<string>();
  let created = 0;
  let updated = 0;
  let skipped = 0;
  const importedIds: string[] = [];

  for (const item of parsed) {
    const moduleName = item.moduleName || "默认分组";
    const moduleId = ensureModule(projectId, moduleName);
    seenModules.add(moduleName);

    const row = toInterfaceRow(projectId, item, moduleId, { stripBase: opts.stripBase });
    const hit = existing.find((i) =>
      String(i.module_id) === moduleId &&
      String(i.method).toUpperCase() === row.method &&
      String(i.url) === row.url &&
      String(i.name) === row.name
    );

    if (hit) {
      update("api_interfaces", String(hit.id), {
        name: row.name, method: row.method, url: row.url,
        headers: row.headers, params: row.params, path_params: row.path_params,
        body: row.body, updated_at: now(),
      });
      updated += 1;
      importedIds.push(String(hit.id));
    } else {
      const id = createId();
      insert("api_interfaces", { id, ...row });
      created += 1;
      importedIds.push(id);
    }

    if (opts.createEnvironments) {
      const env = ensureEnvironmentForUrl(projectId, item.url);
      if (env && !createdEnvironments.some((e) => e.id === env.id)) createdEnvironments.push({ id: env.id, name: env.name, base_url: env.url });
    }
  }

  return {
    format: sourceType,
    created_count: created,
    updated_count: updated,
    imported_count: created + updated,
    skipped_count: skipped,
    imported_ids: importedIds,
    module_count: seenModules.size,
    created_environments: createdEnvironments,
  };
}

/** 读取项目下的接口（导出用） */
function collectInterfaces(projectId: string) {
  const modules = all("api_modules").filter((m) => String(m.project_id) === projectId);
  const moduleName = new Map(modules.map((m) => [String(m.id), String(m.name)]));
  return all("api_interfaces")
    .filter((i) => String(i.project_id) === projectId)
    .map((i) => {
      const parse = (raw: any, fallback: any) => { try { return typeof raw === "string" ? JSON.parse(raw) : (raw ?? fallback); } catch { return fallback; } };
      const bodyRaw = parse(i.body, {});
      const bodyContent = bodyRaw && typeof bodyRaw === "object" && "content" in bodyRaw ? bodyRaw.content : bodyRaw;
      const bodyType = bodyRaw && typeof bodyRaw === "object" && "type" in bodyRaw ? String(bodyRaw.type) : (bodyContent ? "json" : "none");
      return {
        name: String(i.name || ""),
        description: String(i.description || ""),
        method: String(i.method || "GET"),
        url: String(i.url || ""),
        headers: parse(i.headers, []),
        params: parse(i.params, []),
        pathParams: parse(i.path_params, []),
        bodyType: bodyType === "none" ? "none" : bodyType,
        body: typeof bodyContent === "string" ? bodyContent : (bodyContent ? JSON.stringify(bodyContent) : ""),
        moduleName: moduleName.get(String(i.module_id)) || "",
      };
    });
}

// ── 导入：文件上传 ──

router.post("/import", async (req, res) => {
  const projectId = pid(req);
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }

  const sourceType = String(req.body?.source_type || "") as ImportSourceType;
  const stripBase = String(req.body?.strip_base_url ?? "true") !== "false";
  const createEnvironments = String(req.body?.create_environments ?? "false") === "true";

  try {
    let content = "";
    let effectiveType = sourceType;

    // 文本内容（前端读取文件后提交；或直接粘贴 curl / swagger 文本）
    const text = String(req.body?.content || "").trim();
    const url = String(req.body?.source_url || "").trim();

    if (text) {
      content = text;
      effectiveType = sourceType || detectImportType(content) || "swagger";
    } else if (url && sourceType === "swagger") {
      const fetched = await fetch(url);
      if (!fetched.ok) { res.status(400).json({ error: `拉取 Swagger 失败：HTTP ${fetched.status}` }); return; }
      content = await fetched.text();
      effectiveType = "swagger";
    } else {
      res.status(400).json({ error: "未提供文档内容" });
      return;
    }

    if (!effectiveType || !["swagger", "postman", "curl", "markdown", "har", "insomnia", "apidoc", "apifox", "apipost", "yapi", "apizza", "eolink"].includes(effectiveType)) {
      const detected = detectImportType(content);
      if (!detected) { res.status(400).json({ error: "无法识别文档格式，请手动选择导入格式" }); return; }
      effectiveType = detected;
    }

    const result = importInterfaces(projectId, content, effectiveType, { stripBase, createEnvironments });
    if (!result.created_count && !result.updated_count) {
      res.status(400).json({ error: "未解析到任何接口，请检查文档内容与导入格式" });
      return;
    }
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ error: error?.message || "导入接口文档失败" });
  }
});

// ── 导出 ──

router.get("/export", (req, res) => {
  const projectId = pid(req);
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  const format = String(req.query.export_format || "json") as ExportFormat;
  try {
    const interfaces = collectInterfaces(projectId);
    if (!interfaces.length) { res.status(400).json({ error: "当前项目没有可导出的接口" }); return; }
    const { content, filename, contentType } = exportApiDocument(interfaces as any, format);
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(content);
  } catch (error: any) {
    res.status(500).json({ error: error?.message || "导出接口文档失败" });
  }
});

export default router;
