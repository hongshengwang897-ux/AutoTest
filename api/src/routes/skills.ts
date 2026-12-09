/**
 * Skill 沙箱 — ZIP 上传（安全解压）/ 内容直接创建 / SKILL.md 解析 / 沙箱执行（对齐 WHartTest skills app）
 *
 * Skill 目录存储于 api/data/skills/<skillId>/，执行走 skill-sandbox.ts 护栏
 * （启动器白名单、无 shell、env 白名单、超时整组回收、输出上限）。
 */
import fs from "node:fs";
import path from "node:path";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Router } from "express";
import type { DatabaseSync } from "node:sqlite";
import { getDb } from "../data/db.js";
import { createId, now } from "../data/db-util.js";
import { safeExtractZip, parseSkillDir, parseSkillCommand, validateSkillCommand, runSkillCommand, SkillGuardError } from "../autotest/skill-sandbox.js";

type Row = Record<string, any>;

// 基于 import.meta.url 推导（api/src/routes → api/data/skills），不用 process.cwd()：
// 服务/测试的 cwd 可能是项目根或 api/，用 cwd 会得到 api/api/data/skills 双重路径
const SKILLS_DIR = path.resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "data", "skills");

/** 由 skill_path（存 skillId）解析出 Skill 目录绝对路径 */
function resolveSkillDir(skillId: string): string {
  return path.join(SKILLS_DIR, path.basename(skillId)); // basename 防路径注入
}

function skillApi(row: Row): Row {
  return {
    id: String(row.id), name: String(row.name || ""), description: String(row.description || ""),
    skillContent: String(row.skill_content || ""), skillPath: String(row.skill_path || ""),
    isActive: !!Number(row.is_active ?? 1),
    entryScript: String(row.entry_script || ""), hasEntryScript: !!String(row.entry_script || ""),
    createdAt: String(row.created_at || ""), updatedAt: String(row.updated_at || ""),
  };
}

/** 把 Skill 目录解析出的元数据回写（name/description/entry_script） */
function syncMetaToDb(db: DatabaseSync, skillId: string, meta: { name: string; description: string; entryScript: string | null }): void {
  db.prepare("UPDATE skills SET name=?, description=?, entry_script=?, updated_at=? WHERE id=?")
    .run(meta.name, meta.description, meta.entryScript || "", now(), skillId);
}

/** 新建 Skill（ZIP 或内容）的共享实现 */
async function createSkill(db: DatabaseSync, projectId: string, body: Row): Promise<{ status: number; body: Row }> {
  const skillId = createId();
  const skillDir = path.join(SKILLS_DIR, skillId);
  fs.mkdirSync(skillDir, { recursive: true });
  let meta: { name: string; description: string; entryScript: string | null };
  try {
    if (body?.zipBase64) {
      const buf = Buffer.from(String(body.zipBase64), "base64");
      await safeExtractZip(buf, skillDir);
      meta = parseSkillDir(skillDir);
    } else {
      const content = String(body?.skillContent || "");
      if (!content.trim()) return { status: 400, body: { error: "skillContent 或 zipBase64 必填其一" } };
      fs.writeFileSync(path.join(skillDir, "SKILL.md"), content, "utf8");
      meta = parseSkillDir(skillDir);
      if (body?.name) meta.name = String(body.name);
      if (body?.description) meta.description = String(body.description);
    }
  } catch (err: any) {
    fs.rmSync(skillDir, { recursive: true, force: true });
    const msg = err instanceof SkillGuardError ? err.message : (err?.message || "Skill 导入失败");
    return { status: 400, body: { error: msg } };
  }
  try {
    db.prepare("INSERT INTO skills (id, project_id, created_at, updated_at, name, description, skill_content, skill_path, is_active, entry_script) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(skillId, projectId, now(), now(), meta.name, meta.description,
        body?.skillContent ? String(body.skillContent) : "",
        skillId, 1, meta.entryScript || ""); // skill_path 存 skillId（相对 SKILLS_DIR），cwd 无关
  } catch (err: any) {
    fs.rmSync(skillDir, { recursive: true, force: true });
    if (String(err?.message || "").includes("UNIQUE")) return { status: 400, body: { error: `Skill 名称「${meta.name}」已存在` } };
    throw err;
  }
  return { status: 201, body: skillApi(db.prepare("SELECT * FROM skills WHERE id=?").get(skillId) as Row) };
}

/** Skill CRUD 子路由 */
function skillRoutes(db: DatabaseSync, pid: (req: any) => string): Router {
  const router = Router();
  router.get("/", (req, res) => {
    // FIX-P2-PROJECT：按项目隔离（此前全量返回，项目 B 可见/可删项目 A 的 Skill）
    const projectId = pid(req);
    if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
    const rows = db.prepare("SELECT * FROM skills WHERE project_id=? ORDER BY created_at DESC").all(projectId) as Row[];
    res.json({ items: rows.map(skillApi), total: rows.length });
  });
  router.post("/", async (req, res) => {
    const out = await createSkill(db, pid(req), req.body || {});
    res.status(out.status).json(out.body);
  });
  router.put("/:id", (req, res) => {
    const row = db.prepare("SELECT * FROM skills WHERE id=?").get(req.params.id) as Row | undefined;
    if (!row) { res.status(404).json({ error: "not found" }); return; }
    const sets: string[] = ["updated_at=?"]; const params: any[] = [now()];
    const b = req.body || {};
    if (b.name !== undefined) { sets.push("name=?"); params.push(String(b.name)); }
    if (b.description !== undefined) { sets.push("description=?"); params.push(String(b.description)); }
    if (b.isActive !== undefined) { sets.push("is_active=?"); params.push(b.isActive ? 1 : 0); }
    params.push(String(row.id));
    db.prepare(`UPDATE skills SET ${sets.join(",")} WHERE id=?`).run(...params);
    res.json(skillApi(db.prepare("SELECT * FROM skills WHERE id=?").get(String(row.id)) as Row));
  });
  router.delete("/:id", (req, res) => {
    const row = db.prepare("SELECT * FROM skills WHERE id=?").get(req.params.id) as Row | undefined;
    if (!row) { res.status(404).json({ error: "not found" }); return; }
    // 路径守卫：resolveSkillDir 内用 basename 防路径注入，确保位于 SKILLS_DIR 下
    if (row.skill_path) {
      const resolved = resolveSkillDir(String(row.skill_path));
      if (resolved.startsWith(SKILLS_DIR + path.sep)) fs.rmSync(resolved, { recursive: true, force: true });
      else console.warn("[Skill] 跳过非预期路径:", resolved);
    }
    db.prepare("DELETE FROM skill_executions WHERE skill_id=?").run(String(row.id));
    db.prepare("DELETE FROM skills WHERE id=?").run(String(row.id));
    res.json({ ok: true });
  });
  return router;
}

/** Skill 执行子路由 */
function executionRoutes(db: DatabaseSync, pid: (req: any) => string): Router {
  const router = Router();
  router.post("/:id/execute", async (req, res) => {
    const row = db.prepare("SELECT * FROM skills WHERE id=?").get(req.params.id) as Row | undefined;
    if (!row) { res.status(404).json({ error: "Skill 不存在" }); return; }
    if (!Number(row.is_active)) { res.status(400).json({ error: "该 Skill 已停用" }); return; }
    const command = String(req.body?.command || "").trim();
    if (!command) { res.status(400).json({ error: "command 必填" }); return; }

    let argv: string[]; let envOverrides: Record<string, string> = {};
    try {
      const parsed = parseSkillCommand(command);
      argv = parsed.argv; envOverrides = parsed.envOverrides;
      validateSkillCommand(argv); // 校验前置：护栏拒绝立即返回 400
    } catch (err: any) {
      res.status(400).json({ error: err instanceof SkillGuardError ? err.message : (err?.message || "命令解析失败") });
      return;
    }

    const skillDir = row.skill_path ? resolveSkillDir(String(row.skill_path)) : null;
    if (!skillDir || !fs.existsSync(skillDir)) { res.status(400).json({ error: "Skill 目录缺失，请重新导入" }); return; }

    const execId = createId();
    db.prepare("INSERT INTO skill_executions (id, project_id, created_at, updated_at, skill_id, command, status) VALUES (?,?,?,?,?,?,?)")
      .run(execId, pid(req), now(), now(), String(row.id), command, "running");
    // timeoutMs 钳制在 1s~300s：防用户传超大值长期占用后台进程
    const timeoutMs = Math.min(Math.max(Number(req.body?.timeoutMs) || 120000, 1000), 300000);
    void (async () => {
      try {
        const result = await runSkillCommand(argv, { cwd: skillDir, envOverrides, timeoutMs });
        db.prepare("UPDATE skill_executions SET exit_code=?, stdout=?, stderr=?, duration=?, status=?, error_message=?, updated_at=? WHERE id=?")
          .run(result.exitCode, result.stdout, result.stderr, result.duration,
            result.timedOut ? "timeout" : (result.exitCode === 0 ? "completed" : "failed"),
            result.timedOut ? `执行超时（${Math.round(timeoutMs / 1000)}s）` : "", now(), execId);
      } catch (err: any) {
        db.prepare("UPDATE skill_executions SET status='failed', error_message=?, duration=?, updated_at=? WHERE id=?")
          .run(String(err?.message || err).slice(0, 500), 0, now(), execId);
      }
    })().catch((err) => console.error("[Skill] 后台执行异常:", err));
    res.json({ executionId: execId });
  });

  router.get("/executions/:id", (req, res) => {
    const row = db.prepare("SELECT * FROM skill_executions WHERE id=?").get(req.params.id) as Row | undefined;
    if (!row) { res.status(404).json({ error: "not found" }); return; }
    res.json({
      id: String(row.id), skillId: String(row.skill_id || ""), command: String(row.command || ""),
      exitCode: row.exit_code == null ? null : Number(row.exit_code),
      stdout: String(row.stdout || ""), stderr: String(row.stderr || ""),
      duration: Number(row.duration) || 0, status: String(row.status || "pending"),
      errorMessage: String(row.error_message || ""), createdAt: String(row.created_at || ""),
    });
  });

  router.get("/:id/executions", (req, res) => {
    const rows = db.prepare("SELECT * FROM skill_executions WHERE skill_id=? ORDER BY created_at DESC LIMIT 50").all(req.params.id) as Row[];
    res.json({ items: rows.map((r) => ({
      id: String(r.id), command: String(r.command || ""), exitCode: r.exit_code == null ? null : Number(r.exit_code),
      status: String(r.status || "pending"), duration: Number(r.duration) || 0, createdAt: String(r.created_at || ""),
    })), total: rows.length });
  });

  return router;
}

export function createSkillsRouter(dbOverride?: DatabaseSync): Router {
  const router = Router();
  const db = dbOverride ?? getDb();
  const pid = (req: any) => String(req.query.projectId || req.body?.projectId || "");
  router.use(skillRoutes(db, pid));
  router.use(executionRoutes(db, pid));
  return router;
}
