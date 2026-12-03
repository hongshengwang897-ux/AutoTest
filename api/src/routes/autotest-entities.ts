import { Router } from "express";
import { createEntityStore } from "./autotest-api-store.js";
import { getDb } from "../data/db.js";

/** 通用 CRUD 路由工厂：projectId 从 query/body 读取。POST 缺失时明确报错，杜绝静默落到空项目（前端按项目查列表会"看不到"） */
export function crudRouter(table: string): Router {
  const router = Router();
  const store = createEntityStore(getDb(), table);
  const pid = (req: any) => String(req.query.projectId || req.body?.projectId || "");

  router.get("/", (req, res) => res.json(store.list(pid(req))));
  router.get("/:id", (req, res) => {
    const item = store.get(pid(req), req.params.id);
    if (!item) { res.status(404).json({ error: "not found" }); return; }
    res.json(item);
  });
  router.post("/", (req, res) => {
    const projectId = pid(req);
    if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
    res.status(201).json(store.create({ ...(req.body || {}), projectId }));
  });
  router.put("/:id", (req, res) => {
    const item = store.update(pid(req), req.params.id, req.body || {});
    if (!item) { res.status(404).json({ error: "not found" }); return; }
    res.json(item);
  });
  router.delete("/:id", (req, res) => {
    if (!store.remove(pid(req), req.params.id)) { res.status(404).json({ error: "not found" }); return; }
    res.json({ ok: true });
  });
  return router;
}
