/**
 * 测试用例管理 — 功能测试用例（区别于接口/UI 自动化用例）
 *
 * 能力（对齐通用测试平台测试用例模块）：
 * - 5 级模块树（testcase_modules）
 * - 7 种测试类型 + P0-P3 等级 + 审核状态流转（testcases）
 * - 用例步骤（testcase_steps）
 * - 测试套件（test_suites + test_suite_cases，含最大并发数配置）
 * - 批量操作：批量创建/编辑（等级/类型/状态）/移动（模块）/删除
 * - Excel 导入/导出（xlsx 库，内置默认字段映射模板）
 */
import { Router } from "express";
import type { DatabaseSync } from "node:sqlite";
import * as XLSX from "xlsx";
import { getDb } from "../data/db.js";
import { createId, now } from "../data/db-util.js";
import { createEntityStore } from "./autotest-api-store.js";
import { createTestcaseExecuteRouter } from "./testcase-execute.js";

type Row = Record<string, any>;
type Pid = (req: any) => string;

function requireProjectId(req: any, res: any): string | null {
  const projectId = String(req.query?.projectId || req.body?.projectId || "").trim();
  if (!projectId) {
    res.status(400).json({ error: "projectId 必填" });
    return null;
  }
  return projectId;
}

export const TEST_TYPES = [
  { value: "smoke", label: "冒烟测试" },
  { value: "functional", label: "功能测试" },
  { value: "boundary", label: "边界测试" },
  { value: "exception", label: "异常测试" },
  { value: "permission", label: "权限测试" },
  { value: "security", label: "安全测试" },
  { value: "compatibility", label: "兼容性测试" },
] as const;

export const REVIEW_STATUSES = [
  { value: "pending_review", label: "待审核" },
  { value: "approved", label: "通过" },
  { value: "needs_optimization", label: "优化" },
  { value: "optimization_pending_review", label: "优化待审核" },
  { value: "unavailable", label: "不可用" },
] as const;

export const CASE_LEVELS = ["P0", "P1", "P2", "P3"] as const;

/** 审核状态允许的流转（其余拒绝） */
const REVIEW_TRANSITIONS: Record<string, string[]> = {
  pending_review: ["approved", "needs_optimization", "unavailable"],
  approved: ["needs_optimization", "unavailable"],
  needs_optimization: ["optimization_pending_review", "unavailable"],
  optimization_pending_review: ["approved", "needs_optimization"],
  unavailable: ["pending_review"],
};

const typeLabel = (v: string) => TEST_TYPES.find((t) => t.value === v)?.label || v;
const statusLabel = (v: string) => REVIEW_STATUSES.find((s) => s.value === v)?.label || v;

function testcaseApi(row: Row, db: DatabaseSync) {
  const projectId = String(row.projectId ?? row.project_id ?? "");
  const steps = (db.prepare("SELECT * FROM testcase_steps WHERE testcase_id=? AND project_id=? ORDER BY step_number ASC").all(row.id, projectId) as Row[]).map((s) => ({
    id: String(s.id), stepNumber: Number(s.step_number) || 1,
    description: String(s.description || ""), expectedResult: String(s.expected_result || ""),
  }));
  return {
    id: String(row.id), projectId: String(row.projectId ?? row.project_id ?? ""),
    moduleId: String(row.moduleId ?? row.module_id ?? ""), name: String(row.name || ""),
    precondition: String(row.precondition || ""), level: String(row.level || "P2"),
    testType: String(row.testType ?? row.test_type ?? "functional"),
    reviewStatus: String(row.reviewStatus ?? row.review_status ?? "pending_review"),
    notes: String(row.notes || ""), uiTestcaseId: String(row.uiTestcaseId ?? row.ui_testcase_id ?? ""),
    executionMode: String(row.executionMode ?? row.execution_mode ?? ""),
    displayNo: Number(row.display_no) || 0,
    creator: String(row.creator || "admin"),
    steps, createdAt: String(row.createdAt ?? row.created_at ?? ""), updatedAt: String(row.updatedAt ?? row.updated_at ?? ""),
  };
}

function moduleApi(row: Row) {
  return {
    id: String(row.id),
    projectId: String(row.projectId ?? row.project_id ?? ""),
    name: String(row.name || ""),
    parentId: String(row.parentId ?? row.parent_id ?? ""),
    level: Number(row.level) || 1,
    sortOrder: Number(row.sortOrder ?? row.sort_order) || 0,
  };
}

/** 递归校验模块层级 ≤ 5；moduleId 非空时同时检查环 */
function assertModuleDepth(db: DatabaseSync, projectId: string, parentId: string, moduleId = ""): string | null {
  if (!parentId) return null;
  let currentId: string | undefined = parentId;
  let depth = 0;
  while (currentId) {
    depth += 1;
    if (depth >= 5) return "模块层级不能超过 5 级";
    const row = db.prepare("SELECT parent_id FROM testcase_modules WHERE id=? AND project_id=?").get(currentId, projectId) as Row | undefined;
    if (!row) return "父模块不存在";
    currentId = String(row.parent_id || "");
    if (moduleId && currentId === moduleId) return "模块父子关系存在环";
  }
  return null;
}

/** 写入用例 + 步骤（步骤全量替换）；existingId 为空时新建 */
export function upsertTestcase(db: DatabaseSync, projectId: string, body: Row, existingId?: string) {
  const ts = now();
  let caseId = existingId || "";
  if (caseId) {
    const existing = db.prepare("SELECT execution_mode FROM testcases WHERE id=? AND project_id=?").get(caseId, projectId) as Row | undefined;
    const executionMode = String(body.executionMode ?? existing?.execution_mode ?? "");
    db.prepare(
      `UPDATE testcases SET updated_at=?, name=?, precondition=?, level=?, test_type=?, review_status=?, notes=?, ui_testcase_id=?, execution_mode=?, module_id=? WHERE id=? AND project_id=?`
    ).run(
      ts, String(body.name || "未命名用例"), String(body.precondition || ""),
      String(body.level || "P2"), String(body.testType || "functional"),
      String(body.reviewStatus || "pending_review"), String(body.notes || ""),
      String(body.uiTestcaseId || ""), executionMode, String(body.moduleId || ""), caseId, projectId,
    );
  } else {
    caseId = createId();
    // FIX-TC-REWORK：display_no = 项目内当前最大序号 + 1（WHartTest CE 的数字 ID 语义，可排序）。
    // 用标量子查询在 INSERT 语句内取号——单语句原子，天然防并发双插与读时序问题
    db.prepare(
      `INSERT INTO testcases (id, project_id, created_at, updated_at, module_id, name, precondition, level, test_type, review_status, notes, ui_testcase_id, execution_mode, display_no, creator)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,(SELECT COALESCE(MAX(display_no), 0) + 1 FROM testcases WHERE project_id=?),?)`
    ).run(
      caseId, projectId, ts, ts, String(body.moduleId || ""),
      String(body.name || "未命名用例"), String(body.precondition || ""),
      String(body.level || "P2"), String(body.testType || "functional"),
      String(body.reviewStatus || "pending_review"), String(body.notes || ""),
      String(body.uiTestcaseId || ""), String(body.executionMode || ""),
      projectId, String(body.creator || "admin"),
    );
  }
  db.prepare("DELETE FROM testcase_steps WHERE testcase_id=? AND project_id=?").run(caseId, projectId);
  const steps: Row[] = Array.isArray(body.steps) ? body.steps : [];
  const insert = db.prepare("INSERT INTO testcase_steps (id, project_id, created_at, updated_at, testcase_id, step_number, description, expected_result) VALUES (?,?,?,?,?,?,?,?)");
  steps.forEach((s, i) => {
    insert.run(createId(), projectId, ts, ts, caseId, i + 1, String(s.description || ""), String(s.expectedResult || ""));
  });
  const row = db.prepare("SELECT * FROM testcases WHERE id=? AND project_id=?").get(caseId, projectId) as Row;
  return testcaseApi(row, db);
}

// ── 模块树子路由 ──
function moduleRoutes(db: DatabaseSync, pid: Pid): Router {
  const router = Router();
  const store = () => createEntityStore(db, "testcase_modules");
  router.use((req, res, next) => { if (!requireProjectId(req, res)) return; next(); });

  router.get("/modules", (req, res) => res.json(store().list(pid(req))));

  router.get("/modules/:id", (req, res) => {
    const item = store().get(pid(req), req.params.id);
    if (!item) { res.status(404).json({ error: "not found" }); return; }
    res.json(item);
  });

  router.post("/modules", (req, res) => {
    const projectId = pid(req);
    if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
    const body = req.body || {};
    const parentId = String(body.parentId || "");
    const depthErr = assertModuleDepth(db, projectId, parentId);
    if (depthErr) { res.status(400).json({ error: depthErr }); return; }
    let level = 1;
    if (parentId) {
      const parent = db.prepare("SELECT level FROM testcase_modules WHERE id=? AND project_id=?").get(parentId, projectId) as Row | undefined;
      level = parent ? Number(parent.level) + 1 : 1;
    }
    const row = store().create({ projectId, name: body.name || "未命名模块", parentId, level, sortOrder: Number(body.sortOrder) || 0 });
    res.status(201).json(moduleApi(row as Row));
  });

  router.put("/modules/:id", (req, res) => {
    const projectId = pid(req);
    const body = req.body || {};
    const existing = db.prepare("SELECT * FROM testcase_modules WHERE id=? AND project_id=?").get(req.params.id, projectId) as Row | undefined;
    if (!existing) { res.status(404).json({ error: "not found" }); return; }
    const parentId = String(body.parentId ?? existing.parent_id);
    if (parentId === String(req.params.id)) { res.status(400).json({ error: "父模块不能是自己" }); return; }
    const depthErr = assertModuleDepth(db, projectId, parentId, String(req.params.id));
    if (depthErr) { res.status(400).json({ error: depthErr }); return; }
    let level = 1;
    if (parentId) {
      const parent = db.prepare("SELECT level FROM testcase_modules WHERE id=? AND project_id=?").get(parentId, projectId) as Row | undefined;
      level = parent ? Number(parent.level) + 1 : 1;
    }
    const row = store().update(projectId, req.params.id, { name: body.name, parentId, level, sortOrder: body.sortOrder });
    if (!row) { res.status(404).json({ error: "not found" }); return; }
    res.json(moduleApi(row as Row));
  });

  router.delete("/modules/:id", (req, res) => {
    const projectId = pid(req);
    const id = req.params.id;
    const childCount = (db.prepare("SELECT COUNT(*) AS n FROM testcase_modules WHERE parent_id=? AND project_id=?").get(id, projectId) as { n: number }).n;
    if (childCount > 0) { res.status(400).json({ error: "请先删除子模块" }); return; }
    const caseCount = (db.prepare("SELECT COUNT(*) AS n FROM testcases WHERE module_id=? AND project_id=?").get(id, projectId) as { n: number }).n;
    if (caseCount > 0) { res.status(400).json({ error: `该模块下有 ${caseCount} 条用例，请先移动或删除` }); return; }
    if (!store().remove(projectId, id)) { res.status(404).json({ error: "not found" }); return; }
    res.json({ ok: true });
  });

  return router;
}

// ── 用例子路由（CRUD + 审核流转）──
/** 选中模块时收集其全部子孙模块 id（BFS） */
function collectModuleIds(db: DatabaseSync, projectId: string, moduleId: string): string[] {
  const moduleIds = [moduleId];
  let frontier = [moduleId];
  while (frontier.length) {
    const placeholders = frontier.map(() => "?").join(",");
    const children = db.prepare(`SELECT id FROM testcase_modules WHERE project_id=? AND parent_id IN (${placeholders})`).all(projectId, ...frontier) as Row[];
    moduleIds.push(...children.map((c) => String(c.id)));
    frontier = children.map((c) => String(c.id));
  }
  return moduleIds;
}

/** 列表筛选：模块（含子孙）/ 类型 / 审核状态（逗号分隔多选）/ 等级 / 名称搜索 */
function filterCaseRows(db: DatabaseSync, projectId: string, rows: Row[], q: Record<string, string>): Row[] {
  let result = rows;
  if (q.moduleId) {
    const moduleIds = collectModuleIds(db, projectId, q.moduleId);
    result = result.filter((r) => moduleIds.includes(String(r.module_id)));
  }
  if (q.testType) result = result.filter((r) => r.test_type === q.testType);
  // FIX-TC-REWORK：审核状态支持逗号分隔多选（对齐 WHartTest CE 的状态 chips 筛选）
  if (q.reviewStatus) {
    const wanted = q.reviewStatus.split(",").map((s) => s.trim()).filter(Boolean);
    result = result.filter((r) => wanted.includes(String(r.review_status || "pending_review")));
  }
  if (q.level) result = result.filter((r) => r.level === q.level);
  if (q.search) result = result.filter((r) => String(r.name).includes(q.search));
  return result;
}

function testcaseRoutes(db: DatabaseSync, pid: Pid): Router {
  const router = Router();
  router.use((req, res, next) => { if (!requireProjectId(req, res)) return; next(); });

  router.get("/testcases", (req, res) => {
    const projectId = pid(req);
    const query = {
      moduleId: String(req.query.moduleId || ""),
      testType: String(req.query.testType || ""),
      reviewStatus: String(req.query.reviewStatus || ""),
      level: String(req.query.level || ""),
      search: String(req.query.search || ""),
    };
    const rows = db.prepare("SELECT * FROM testcases WHERE project_id=? ORDER BY created_at DESC").all(projectId) as Row[];
    const filtered = filterCaseRows(db, projectId, rows, query);
    res.json({ items: filtered.map((r) => testcaseApi(r, db)), total: filtered.length });
  });

  router.post("/testcases", (req, res) => {
    const projectId = pid(req);
    if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
    res.status(201).json(upsertTestcase(db, projectId, req.body || {}));
  });

  router.get("/testcases/:id", (req, res) => {
    const projectId = pid(req);
    const row = db.prepare("SELECT * FROM testcases WHERE id=? AND project_id=?").get(req.params.id, projectId) as Row | undefined;
    if (!row) { res.status(404).json({ error: "not found" }); return; }
    res.json(testcaseApi(row, db));
  });

  router.put("/testcases/:id", (req, res) => {
    const projectId = pid(req);
    const row = db.prepare("SELECT * FROM testcases WHERE id=? AND project_id=?").get(req.params.id, projectId) as Row | undefined;
    if (!row) { res.status(404).json({ error: "not found" }); return; }
    res.json(upsertTestcase(db, projectId, req.body || {}, String(row.id)));
  });

  router.delete("/testcases/:id", (req, res) => {
    const projectId = pid(req);
    const exists = db.prepare("SELECT id FROM testcases WHERE id=? AND project_id=?").get(req.params.id, projectId);
    if (!exists) { res.status(404).json({ error: "not found" }); return; }
    db.prepare("DELETE FROM testcase_steps WHERE testcase_id=? AND project_id=?").run(req.params.id, projectId);
    db.prepare("DELETE FROM test_suite_cases WHERE testcase_id=? AND project_id=?").run(req.params.id, projectId);
    const changes = db.prepare("DELETE FROM testcases WHERE id=? AND project_id=?").run(req.params.id, projectId).changes;
    if (!changes) { res.status(404).json({ error: "not found" }); return; }
    res.json({ ok: true });
  });

  // 审核状态流转
  router.post("/testcases/:id/review", (req, res) => {
    const target = String(req.body?.status || "");
    if (!REVIEW_STATUSES.some((s) => s.value === target)) { res.status(400).json({ error: "非法的审核状态" }); return; }
    const projectId = pid(req);
    const row = db.prepare("SELECT * FROM testcases WHERE id=? AND project_id=?").get(req.params.id, projectId) as Row | undefined;
    if (!row) { res.status(404).json({ error: "not found" }); return; }
    const current = String(row.review_status || "pending_review");
    if (!REVIEW_TRANSITIONS[current]?.includes(target)) {
      res.status(400).json({ error: `不允许从「${statusLabel(current)}」流转到「${statusLabel(target)}」` });
      return;
    }
    db.prepare("UPDATE testcases SET review_status=?, updated_at=? WHERE id=? AND project_id=?").run(target, now(), req.params.id, projectId);
    const updated = db.prepare("SELECT * FROM testcases WHERE id=? AND project_id=?").get(req.params.id, projectId) as Row;
    res.json(testcaseApi(updated, db));
  });

  // FIX-TC-REWORK：复制用例（对齐 WHartTest CE 操作列的「复制」）——
  // 新名 = 原名-副本、审核状态回到待审核、清空 UI 绑定，步骤全量复制
  router.post("/testcases/:id/duplicate", (req, res) => {
    const projectId = pid(req);
    const source = db.prepare("SELECT * FROM testcases WHERE id=? AND project_id=?").get(req.params.id, projectId) as Row | undefined;
    if (!source) { res.status(404).json({ error: "not found" }); return; }
    const ts = now();
    const caseId = createId();
    db.prepare(
      `INSERT INTO testcases (id, project_id, created_at, updated_at, module_id, name, precondition, level, test_type, review_status, notes, ui_testcase_id, execution_mode, display_no, creator)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,(SELECT COALESCE(MAX(display_no), 0) + 1 FROM testcases WHERE project_id=?),?)`
    ).run(
      caseId, projectId, ts, ts, String(source.module_id || ""),
      `${String(source.name || "未命名用例")}-副本`, String(source.precondition || ""),
      String(source.level || "P2"), String(source.test_type || "functional"),
      "pending_review", String(source.notes || ""),
      "", String(source.execution_mode || ""),
      projectId, String(source.creator || "admin"),
    );
    const steps = db.prepare("SELECT * FROM testcase_steps WHERE testcase_id=? AND project_id=? ORDER BY step_number ASC").all(req.params.id, projectId) as Row[];
    const insert = db.prepare("INSERT INTO testcase_steps (id, project_id, created_at, updated_at, testcase_id, step_number, description, expected_result) VALUES (?,?,?,?,?,?,?,?)");
    steps.forEach((s, i) => {
      insert.run(createId(), projectId, ts, ts, caseId, i + 1, String(s.description || ""), String(s.expected_result || ""));
    });
    const row = db.prepare("SELECT * FROM testcases WHERE id=? AND project_id=?").get(caseId, projectId) as Row;
    res.status(201).json(testcaseApi(row, db));
  });

  return router;
}

// ── 批量操作子路由 ──
function batchRoutes(db: DatabaseSync, pid: Pid): Router {
  const router = Router();
  router.use((req, res, next) => { if (!requireProjectId(req, res)) return; next(); });

  router.post("/testcases/batch-delete", (req, res) => {
    const projectId = pid(req);
    const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
    if (!ids.length) { res.status(400).json({ error: "请提供要删除的用例 ID 列表" }); return; }
    const placeholders = ids.map(() => "?").join(",");
    db.prepare(`DELETE FROM testcase_steps WHERE project_id=? AND testcase_id IN (${placeholders})`).run(projectId, ...ids);
    db.prepare(`DELETE FROM test_suite_cases WHERE project_id=? AND testcase_id IN (${placeholders})`).run(projectId, ...ids);
    const changes = db.prepare(`DELETE FROM testcases WHERE project_id=? AND id IN (${placeholders})`).run(projectId, ...ids).changes;
    res.json({ ok: true, deleted: changes });
  });

  // 批量编辑：等级 / 类型 / 审核状态（仅提供出现的字段）
  router.post("/testcases/batch-update", (req, res) => {
    const projectId = pid(req);
    const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
    if (!ids.length) { res.status(400).json({ error: "请提供用例 ID 列表" }); return; }
    const body = req.body || {};
    const sets: string[] = ["updated_at=?"];
    const params: any[] = [now()];
    // FIX-F5：批量改审核状态必须逐条校验状态机（此前任意改，approved 可被批量改回待审核，绕过审核流）
    let reviewTarget = "";
    if (body.reviewStatus) {
      reviewTarget = String(body.reviewStatus);
      if (!REVIEW_STATUSES.some((s) => s.value === reviewTarget)) { res.status(400).json({ error: "非法的审核状态" }); return; }
    }
    if (body.level) { sets.push("level=?"); params.push(String(body.level)); }
    if (body.testType) { sets.push("test_type=?"); params.push(String(body.testType)); }
    if (reviewTarget) { sets.push("review_status=?"); params.push(reviewTarget); }
    if (sets.length === 1) { res.status(400).json({ error: "请提供要更新的字段（level/testType/reviewStatus）" }); return; }
    const getStmt = db.prepare("SELECT id, review_status FROM testcases WHERE id=? AND project_id=?");
    const updateStmt = db.prepare(`UPDATE testcases SET ${sets.join(",")} WHERE project_id=? AND id=?`);
    let updated = 0;
    const skipped: Array<{ id: string; from: string; reason: string }> = [];
    for (const id of ids) {
      if (reviewTarget) {
        const row = getStmt.get(id, projectId) as Row | undefined;
        if (!row) { skipped.push({ id, from: "", reason: "用例不存在" }); continue; }
        const current = String(row.review_status || "pending_review");
        if (!REVIEW_TRANSITIONS[current]?.includes(reviewTarget)) {
          skipped.push({ id, from: current, reason: `不允许从「${statusLabel(current)}」变更为「${statusLabel(reviewTarget)}」` });
          continue;
        }
      }
      const runParams = [...params, projectId, id];
      updated += Number(updateStmt.run(...runParams).changes);
    }
    res.json({ ok: true, updated, skippedCount: skipped.length, skipped });
  });

  // 批量移动到目标模块
  router.post("/testcases/batch-move", (req, res) => {
    const projectId = pid(req);
    const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
    const moduleId = String(req.body?.moduleId || "");
    if (!ids.length) { res.status(400).json({ error: "请提供用例 ID 列表" }); return; }
    if (moduleId && !db.prepare("SELECT id FROM testcase_modules WHERE id=? AND project_id=?").get(moduleId, projectId)) {
      res.status(400).json({ error: "目标模块不存在" }); return;
    }
    const placeholders = ids.map(() => "?").join(",");
    const changes = db.prepare(`UPDATE testcases SET module_id=?, updated_at=? WHERE project_id=? AND id IN (${placeholders})`).run(moduleId, now(), projectId, ...ids).changes;
    res.json({ ok: true, moved: changes });
  });

  // 批量创建：rows 数组一次写入多条
  router.post("/testcases/batch-create", (req, res) => {
    const projectId = pid(req);
    const rows: Row[] = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (!rows.length) { res.status(400).json({ error: "请提供用例数据 rows" }); return; }
    const created: string[] = [];
    for (const row of rows) {
      const api = upsertTestcase(db, projectId, { ...row, reviewStatus: row.reviewStatus || "pending_review" });
      created.push(api.id);
    }
    res.status(201).json({ ok: true, created: created.length, ids: created });
  });

  return router;
}

// ── 测试套件子路由 ──
function suiteRoutes(db: DatabaseSync, pid: Pid): Router {
  const router = Router();
  const store = () => createEntityStore(db, "test_suites");
  router.use((req, res, next) => { if (!requireProjectId(req, res)) return; next(); });

  function suiteApi(row: Row) {
    const projectId = String(row.projectId ?? row.project_id ?? "");
    const caseIds = (db.prepare("SELECT testcase_id FROM test_suite_cases WHERE suite_id=? AND project_id=?").all(row.id, projectId) as Row[]).map((r) => String(r.testcase_id));
    return {
      id: String(row.id), projectId: String(row.projectId ?? row.project_id ?? ""),
      name: String(row.name || ""), description: String(row.description || ""),
      maxConcurrentTasks: Number(row.maxConcurrentTasks ?? row.max_concurrent_tasks) || 1,
      caseIds, createdAt: String(row.createdAt ?? row.created_at ?? ""), updatedAt: String(row.updatedAt ?? row.updated_at ?? ""),
    };
  }

  router.get("/suites", (req, res) => {
    const rows = db.prepare("SELECT * FROM test_suites WHERE project_id=? ORDER BY created_at DESC").all(pid(req)) as Row[];
    res.json({ items: rows.map((r) => suiteApi(r)), total: rows.length });
  });

  router.get("/suites/:id", (req, res) => {
    const projectId = pid(req);
    const row = db.prepare("SELECT * FROM test_suites WHERE id=? AND project_id=?").get(req.params.id, projectId) as Row | undefined;
    if (!row) { res.status(404).json({ error: "not found" }); return; }
    res.json(suiteApi(row));
  });

  router.post("/suites", (req, res) => {
    const projectId = pid(req);
    if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
    const body = req.body || {};
    const row = store().create({
      projectId, name: body.name || "未命名套件", description: body.description || "",
      maxConcurrentTasks: Math.max(1, Number(body.maxConcurrentTasks) || 1),
    });
    const caseIds: string[] = Array.isArray(body.caseIds) ? body.caseIds.map(String) : [];
    const insert = db.prepare("INSERT INTO test_suite_cases (id, project_id, created_at, updated_at, suite_id, testcase_id) VALUES (?,?,?,?,?,?)");
    const ts = now();
    for (const cid of caseIds) insert.run(createId(), projectId, ts, ts, (row as Row).id, cid);
    res.status(201).json(suiteApi(row as Row));
  });

  router.put("/suites/:id", (req, res) => {
    const projectId = pid(req);
    const body = req.body || {};
    const existing = db.prepare("SELECT * FROM test_suites WHERE id=? AND project_id=?").get(req.params.id, projectId) as Row | undefined;
    if (!existing) { res.status(404).json({ error: "not found" }); return; }
    const row = store().update(projectId, req.params.id, {
      name: body.name, description: body.description,
      maxConcurrentTasks: Math.max(1, Number(body.maxConcurrentTasks) || 1),
    });
    if (!row) { res.status(404).json({ error: "not found" }); return; }
    if (Array.isArray(body.caseIds)) {
      db.prepare("DELETE FROM test_suite_cases WHERE suite_id=? AND project_id=?").run(req.params.id, projectId);
      const insert = db.prepare("INSERT INTO test_suite_cases (id, project_id, created_at, updated_at, suite_id, testcase_id) VALUES (?,?,?,?,?,?)");
      const ts = now();
      for (const cid of body.caseIds.map(String)) insert.run(createId(), projectId, ts, ts, req.params.id, cid);
    }
    res.json(suiteApi(row as Row));
  });

  router.delete("/suites/:id", (req, res) => {
    const projectId = pid(req);
    db.prepare("DELETE FROM test_suite_cases WHERE suite_id=? AND project_id=?").run(req.params.id, projectId);
    if (!store().remove(projectId, req.params.id)) { res.status(404).json({ error: "not found" }); return; }
    res.json({ ok: true });
  });

  return router;
}

// ── Excel 导出子路由 ──
function excelExportRoutes(db: DatabaseSync, pid: Pid): Router {
  const router = Router();
  router.use((req, res, next) => { if (!requireProjectId(req, res)) return; next(); });

  const EXPORT_COLUMNS = [
    { key: "name", title: "用例名称" },
    { key: "moduleName", title: "所属模块" },
    { key: "testType", title: "测试类型" },
    { key: "level", title: "用例等级" },
    { key: "reviewStatus", title: "审核状态" },
    { key: "precondition", title: "前置描述" },
    { key: "steps", title: "测试步骤" },
    { key: "expectedResults", title: "预期结果" },
    { key: "notes", title: "备注" },
  ];

  router.get("/testcases/export-excel", (req, res) => {
    const projectId = pid(req);
    const ids = String(req.query.ids || "").split(",").map((s) => s.trim()).filter(Boolean);
    let rows = db.prepare("SELECT * FROM testcases WHERE project_id=? ORDER BY created_at DESC").all(projectId) as Row[];
    if (ids.length) {
      const placeholders = ids.map(() => "?").join(",");
      rows = db.prepare(`SELECT * FROM testcases WHERE project_id=? AND id IN (${placeholders})`).all(projectId, ...ids) as Row[];
    }
    const moduleName = (id: string) => {
      const m = db.prepare("SELECT name FROM testcase_modules WHERE id=?").get(id) as Row | undefined;
      return m ? String(m.name) : "";
    };
    const data = rows.map((r) => {
      const steps = (db.prepare("SELECT * FROM testcase_steps WHERE testcase_id=? ORDER BY step_number ASC").all(r.id) as Row[]);
      const api = testcaseApi(r, db);
      return {
        用例名称: api.name,
        所属模块: moduleName(String(r.module_id)),
        测试类型: typeLabel(api.testType),
        用例等级: api.level,
        审核状态: statusLabel(api.reviewStatus),
        前置描述: api.precondition,
        测试步骤: steps.map((s) => `${s.step_number}. ${s.description}`).join("\n"),
        预期结果: steps.map((s) => s.expected_result).filter(Boolean).join("\n"),
        备注: api.notes,
      };
    });
    const ws = XLSX.utils.json_to_sheet(data, { header: EXPORT_COLUMNS.map((c) => c.title) });
    ws["!cols"] = [{ wch: 30 }, { wch: 18 }, { wch: 12 }, { wch: 8 }, { wch: 12 }, { wch: 24 }, { wch: 40 }, { wch: 30 }, { wch: 24 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "测试用例");
    const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
    const filename = encodeURIComponent(`测试用例_${new Date().toISOString().slice(0, 10)}.xlsx`);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${filename}`);
    res.end(buffer);
  });

  return router;
}

// ── Excel 导入子路由 ──
function excelImportRoutes(db: DatabaseSync, pid: Pid): Router {
  const router = Router();
  router.use((req, res, next) => { if (!requireProjectId(req, res)) return; next(); });

  router.post("/testcases/import-excel", (req, res) => {
    const projectId = pid(req);
    if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
    // base64 上传（前端读文件转 base64），避免 multipart 依赖
    const base64 = String(req.body?.fileBase64 || "");
    if (!base64) { res.status(400).json({ error: "请上传 Excel 文件（fileBase64）" }); return; }
    let workbook: XLSX.WorkBook;
    try {
      workbook = XLSX.read(Buffer.from(base64, "base64"), { type: "buffer" });
    } catch {
      res.status(400).json({ error: "Excel 文件解析失败，请使用导出的模板格式" }); return;
    }
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!sheet) { res.status(400).json({ error: "Excel 中没有工作表" }); return; }
    const rows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: "" });

    // 模块按名称自动建（找不到就挂在根级）
    const moduleName = (name: string) => {
      if (!name) return "";
      const hit = db.prepare("SELECT id FROM testcase_modules WHERE project_id=? AND name=?").get(projectId, name) as Row | undefined;
      if (hit) return String(hit.id);
      const id = createId();
      const ts = now();
      db.prepare("INSERT INTO testcase_modules (id, project_id, created_at, updated_at, name, parent_id, level, sort_order) VALUES (?,?,?,?,?,?,?,?)")
        .run(id, projectId, ts, ts, name, "", 1, 0);
      return id;
    };

    const typeFromLabel = (label: string) => TEST_TYPES.find((t) => t.label === label || t.value === label)?.value || "functional";
    const statusFromLabel = (label: string) => REVIEW_STATUSES.find((s) => s.label === label || s.value === label)?.value || "pending_review";

    let imported = 0;
    const errors: string[] = [];
    rows.forEach((r, i) => {
      const name = String(r["用例名称"] || "").trim();
      if (!name) { errors.push(`第 ${i + 2} 行缺少用例名称，已跳过`); return; }
      const stepLines = String(r["测试步骤"] || "").split("\n").map((s) => s.trim()).filter(Boolean);
      const expectedLines = String(r["预期结果"] || "").split("\n").map((s) => s.trim()).filter(Boolean);
      const steps = stepLines.map((desc, idx) => ({ description: desc.replace(/^\d+[.、]?\s*/, ""), expectedResult: expectedLines[idx] || "" }));
      upsertTestcase(db, projectId, {
        name, moduleId: moduleName(String(r["所属模块"] || "").trim()),
        testType: typeFromLabel(String(r["测试类型"] || "功能测试")),
        level: CASE_LEVELS.includes(String(r["用例等级"]).trim() as any) ? String(r["用例等级"]).trim() : "P2",
        reviewStatus: statusFromLabel(String(r["审核状态"] || "待审核")),
        precondition: String(r["前置描述"] || ""), notes: String(r["备注"] || ""),
        steps,
      });
      imported += 1;
    });
    res.json({ ok: true, imported, total: rows.length, errors });
  });

  return router;
}

export function createTestcaseCenterRouter(): Router {
  const router = Router();
  const db = getDb();
  const pid: Pid = (req) => String(req.query.projectId || req.body?.projectId || "");
  // 注意：excel 路由必须先于 testcaseRoutes 注册，避免 /testcases/:id 截胡 /testcases/export-excel
  router.use(excelExportRoutes(db, pid));
  router.use(excelImportRoutes(db, pid));
  router.use(moduleRoutes(db, pid));
  router.use(testcaseRoutes(db, pid));
  router.use(batchRoutes(db, pid));
  router.use(suiteRoutes(db, pid));
  // 功能用例执行（三种模式）：/testcases/:id/execute 需先于 /testcases/:id 通用 PUT/DELETE 语义，POST 不冲突
  router.use(createTestcaseExecuteRouter(db, pid));
  return router;
}

export default createTestcaseCenterRouter;
