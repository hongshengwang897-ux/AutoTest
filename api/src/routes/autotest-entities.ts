import { Router } from "express";
import { createEntityStore } from "./autotest-api-store.js";
import { getDb } from "../data/db.js";

/** 合法 HTTP 方法白名单（FIX-P2-VALID：此前 method 可写入任意字符串如 HACK） */
const HTTP_METHODS = new Set(["GET", "POST", "PUT", "DELETE", "PATCH", "HEAD", "OPTIONS"]);

/**
 * 按实体的入参校验（FIX-P2-VALID：此前通用 CRUD 只校验 projectId，空名称/空 URL/非法方法全部入库）。
 * isUpdate=true 时只校验请求体中出现的字段（部分更新语义）。
 */
function validateEntity(table: string, body: Record<string, any>, isUpdate: boolean): string | null {
  if (table === "api_interfaces") {
    if (!isUpdate || body.name !== undefined) {
      if (!String(body.name ?? "").trim()) return "接口名称不能为空";
      if (String(body.name).length > 500) return "接口名称过长（最多 500 字符）";
    }
    if (body.method !== undefined && !HTTP_METHODS.has(String(body.method).toUpperCase())) {
      return `不支持的请求方法「${body.method}」`;
    }
    if (!isUpdate || body.url !== undefined) {
      const type = String(body.type ?? "http");
      // SQL 类型接口以 sql 字段执行，不要求 URL
      if (type !== "sql" && !String(body.url ?? "").trim()) return "接口 URL 不能为空";
    }
  }
  if (table === "api_functions") {
    if (!isUpdate || body.name !== undefined) {
      if (!String(body.name ?? "").trim()) return "函数名称不能为空";
    }
  }
  if (table === "api_modules" || table === "ui_modules" || table === "app_modules") {
    if (!isUpdate || body.name !== undefined) {
      if (!String(body.name ?? "").trim()) return "模块名称不能为空";
    }
  }
  return null;
}

/** 通用 CRUD 路由工厂：projectId 从 query/body 读取。POST 缺失时明确报错，杜绝静默落到空项目（前端按项目查列表会"看不到"） */
export function crudRouter(table: string): Router {
  const router = Router();
  const store = createEntityStore(getDb(), table);
  const pid = (req: any) => String(req.query.projectId || req.body?.projectId || "");

  // list 支持按列过滤（如 moduleId）：把 query 里除 projectId 外的参数透传给 store.list 的 extra。
  // store.list 内部会用「列名白名单」校验，非列参数（page/pageSize 等）自动忽略，安全。
  router.get("/", (req, res) => {
    const projectId = pid(req);
    // FIX-P2-VALID：list 与 /:id 的 projectId 口径对齐（此前缺失时静默查 project_id='' 的脏数据）
    if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
    const { projectId: _pid, ...filters } = req.query;
    const extra = Object.fromEntries(
      Object.entries(filters).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]),
    );
    res.json(store.list(projectId, Object.keys(extra).length ? extra : undefined));
  });
  router.get("/:id", (req, res) => {
    const projectId = pid(req);
    if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
    const item = store.get(projectId, req.params.id);
    if (!item) { res.status(404).json({ error: "not found" }); return; }
    res.json(item);
  });
  router.post("/", (req, res) => {
    const projectId = pid(req);
    if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
    const invalid = validateEntity(table, req.body || {}, false);
    if (invalid) { res.status(400).json({ error: invalid }); return; }
    res.status(201).json(store.create({ ...(req.body || {}), projectId }));
  });
  router.put("/:id", (req, res) => {
    const projectId = pid(req);
    if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
    const invalid = validateEntity(table, req.body || {}, true);
    if (invalid) { res.status(400).json({ error: invalid }); return; }
    const item = store.update(projectId, req.params.id, req.body || {});
    if (!item) { res.status(404).json({ error: "not found" }); return; }
    res.json(item);
  });
  router.delete("/:id", (req, res) => {
    const projectId = pid(req);
    if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
    if (!store.remove(projectId, req.params.id)) { res.status(404).json({ error: "not found" }); return; }
    res.json({ ok: true });
  });
  return router;
}
