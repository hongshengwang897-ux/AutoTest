import { Router } from "express";
import { createEntityStore } from "./autotest-api-store.js";
import { getDb } from "../data/db.js";

/** 通用 CRUD 路由工厂：projectId 从 query/body 读取。POST 缺失时明确报错，杜绝静默落到空项目（前端按项目查列表会"看不到"） */
export function crudRouter(table: string): Router {
  const router = Router();
  const store = createEntityStore(getDb(), table);
  const pid = (req: any) => String(req.query.projectId || req.body?.projectId || "");

  // list 支持按列过滤（如 moduleId）：把 query 里除 projectId 外的参数透传给 store.list 的 extra。
  // store.list 内部会用「列名白名单」校验，非列参数（page/pageSize 等）自动忽略，安全。
  router.get("/", (req, res) => {
    const { projectId: _pid, ...filters } = req.query;
    const extra = Object.fromEntries(
      Object.entries(filters).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]),
    );
    res.json(store.list(pid(req), Object.keys(extra).length ? extra : undefined));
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
    res.status(201).json(store.create({ ...(req.body || {}), projectId }));
  });
  router.put("/:id", (req, res) => {
    const projectId = pid(req);
    if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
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
