import { Router } from "express";
import { getDb } from "../data/db.js";
import { createProjectStore } from "./projects-store.js";

const router = Router();
const store = createProjectStore(getDb());

// GET /api/projects
router.get("/", (_req, res) => {
  res.json({ items: store.list() });
});

// GET /api/projects/:id
router.get("/:id", (req, res) => {
  const project = store.get(req.params.id);
  if (!project) { res.status(404).json({ error: "项目不存在" }); return; }
  res.json(project);
});

// POST /api/projects
router.post("/", (req, res) => {
  try {
    res.status(201).json(store.create(req.body || {}));
  } catch (err: any) {
    res.status(400).json({ error: err.message || "创建失败" });
  }
});

// PUT /api/projects/:id
router.put("/:id", (req, res) => {
  try {
    const updated = store.update(req.params.id, req.body || {});
    if (!updated) { res.status(404).json({ error: "项目不存在" }); return; }
    res.json(updated);
  } catch (err: any) {
    res.status(400).json({ error: err.message || "更新失败" });
  }
});

// DELETE /api/projects/:id
router.delete("/:id", (req, res) => {
  try {
    if (!store.remove(req.params.id)) { res.status(404).json({ error: "项目不存在" }); return; }
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "删除失败" });
  }
});

export default router;
