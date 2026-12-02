import { Router } from "express";
import { createEntityStore } from "./wharttest-api-store.js";
import { getDb } from "../data/db.js";

/** 通用 CRUD 路由工厂：projectId 从 query/body 读取，空值回退默认项目 */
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
  router.post("/", (req, res) => res.status(201).json(store.create(req.body || {})));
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
