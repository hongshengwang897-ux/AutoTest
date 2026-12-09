/**
 * APP 自动化 — 用例/执行装配逻辑
 *
 * 与路由解耦的纯装配层：行 → API 形状、用例+步骤落库、列表过滤、执行记录展开。
 * 便于单测（内存 SQLite 即可），路由层只保留薄 handler。
 */
import type { DatabaseSync } from "node:sqlite";
import { createId, now } from "../data/db-util.js";
import { loadCaseSteps, validateSteps } from "./autotest-app-runner.js";

type Row = Record<string, any>;

/** 步骤草稿归一化（前端 camelCase / 后端 snake_case 都接受） */
export function normalizeStepDraft(s: Row): Row {
  return {
    action: String(s.action || "click"),
    locatorStrategy: String(s.locatorStrategy ?? s.locator_strategy ?? "accessibility id"),
    locatorValue: String(s.locatorValue ?? s.locator_value ?? ""),
    text: String(s.text || ""),
    timeout: Number(s.timeout) || 10,
    description: String(s.description || ""),
    expectedResult: String(s.expectedResult ?? s.expected_result ?? ""),
  };
}

/** 步骤校验失败时写 400 响应；返回 true 表示已响应（handler 直接 return） */
export function rejectIfInvalidSteps(res: any, steps: Row[]): boolean {
  const errors = validateSteps(steps as any);
  if (errors.length) {
    res.status(400).json({
      error: `第 ${errors[0].stepIndex + 1} 步：${errors[0].errors.join("；")}`,
      details: errors,
    });
    return true;
  }
  return false;
}

/** 用例行 → API 形状（附步骤） */
export function testcaseApi(db: DatabaseSync, row: Row) {
  const stepRows = loadCaseSteps(db, String(row.id), String(row.project_id ?? row.projectId ?? ""));
  return {
    id: String(row.id),
    projectId: String(row.project_id ?? row.projectId ?? ""),
    moduleId: String(row.module_id ?? row.moduleId ?? ""),
    appId: String(row.app_id ?? row.appId ?? ""),
    name: String(row.name || ""),
    description: String(row.description || ""),
    level: String(row.level || "P2"),
    status: String(row.status || "draft"),
    precondition: String(row.precondition || ""),
    expectedResult: String(row.expected_result ?? row.expectedResult ?? ""),
    tags: row.tags ?? [],
    steps: stepRows.map((s) => ({
      id: String(s.id),
      order: Number(s.step_order) || 0,
      action: String(s.action || "click"),
      locatorStrategy: String(s.locator_strategy || "accessibility id"),
      locatorValue: String(s.locator_value || ""),
      text: String(s.text || ""),
      timeout: Number(s.timeout) || 10,
      description: String(s.description || ""),
      expectedResult: String(s.expected_result || ""),
    })),
    createdAt: String(row.created_at ?? row.createdAt ?? ""),
    updatedAt: String(row.updated_at ?? row.updatedAt ?? ""),
  };
}

/** 写入用例 + 步骤（步骤全量替换）；existingId 为空时新建 */
export function upsertAppTestcase(db: DatabaseSync, projectId: string, body: Row, existingId?: string) {
  const ts = now();
  let caseId = existingId || "";
  const payload = {
    moduleId: String(body.moduleId ?? body.module_id ?? ""),
    appId: String(body.appId ?? body.app_id ?? ""),
    name: String(body.name || "未命名用例"),
    description: String(body.description || ""),
    level: String(body.level || "P2"),
    status: String(body.status || "draft"),
    precondition: String(body.precondition || ""),
    expectedResult: String(body.expectedResult ?? body.expected_result ?? ""),
    tags: JSON.stringify(Array.isArray(body.tags) ? body.tags : []),
  };
  if (caseId) {
    db.prepare(
      `UPDATE app_testcases SET updated_at=?, module_id=?, app_id=?, name=?, description=?, level=?, status=?, precondition=?, expected_result=?, tags=? WHERE id=?`
    ).run(ts, payload.moduleId, payload.appId, payload.name, payload.description, payload.level,
      payload.status, payload.precondition, payload.expectedResult, payload.tags, caseId);
  } else {
    caseId = createId();
    db.prepare(
      `INSERT INTO app_testcases (id, project_id, created_at, updated_at, module_id, app_id, name, description, level, status, precondition, expected_result, tags)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`
    ).run(caseId, projectId, ts, ts, payload.moduleId, payload.appId, payload.name, payload.description,
      payload.level, payload.status, payload.precondition, payload.expectedResult, payload.tags);
  }
  db.prepare("DELETE FROM app_case_steps WHERE testcase_id=?").run(caseId);
  const list: Row[] = Array.isArray(body.steps) ? body.steps : [];
  const insert = db.prepare(
    `INSERT INTO app_case_steps (id, project_id, created_at, updated_at, testcase_id, step_order, action, locator_strategy, locator_value, text, timeout, description, expected_result)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`
  );
  list.forEach((s, i) => {
    const d = normalizeStepDraft(s);
    insert.run(createId(), projectId, ts, ts, caseId, i + 1,
      d.action, d.locatorStrategy, d.locatorValue, d.text, d.timeout, d.description, d.expectedResult);
  });
  const row = db.prepare("SELECT * FROM app_testcases WHERE id=?").get(caseId) as Row;
  return testcaseApi(db, row);
}

/** 选中模块时包含其全部子孙模块 id */
export function expandModuleIds(db: DatabaseSync, moduleId: string): string[] {
  // FIX-C9: 模块数据一旦成环（parentId 互指/挂到自己的子孙下），原实现会无限扩张 frontier 把接口挂死。
  // 这里用 visited 去重（访问过即跳过）+ 深度上限 50，保证最坏情况也能返回。
  const MAX_DEPTH = 50;
  const ids = [moduleId];
  const visited = new Set<string>([moduleId]);
  let frontier = [moduleId];
  let depth = 0;
  while (frontier.length && depth < MAX_DEPTH) {
    depth += 1;
    const placeholders = frontier.map(() => "?").join(",");
    const children = db.prepare(`SELECT id FROM app_modules WHERE parent_id IN (${placeholders})`).all(...frontier) as Row[];
    const next: string[] = [];
    for (const c of children) {
      const id = String(c.id);
      if (visited.has(id)) continue; // 成环：已访问过直接跳过
      visited.add(id);
      ids.push(id);
      next.push(id);
    }
    frontier = next;
  }
  return ids;
}

/** 按查询参数过滤用例行（moduleId 含子孙 / appId / level / search） */
export function filterTestcaseRows(db: DatabaseSync, rows: Row[], query: Row): Row[] {
  let out = rows;
  const moduleId = String(query.moduleId || "");
  const appId = String(query.appId || "");
  const level = String(query.level || "");
  const search = String(query.search || "");
  if (moduleId) {
    const moduleIds = expandModuleIds(db, moduleId);
    out = out.filter((r) => moduleIds.includes(String(r.module_id)));
  }
  if (appId) out = out.filter((r) => String(r.app_id) === appId);
  if (level) out = out.filter((r) => String(r.level) === level);
  if (search) out = out.filter((r) => String(r.name).includes(search));
  return out;
}

/** JSON 数组字段安全解析（兼容字符串存储 / 已是数组） */
export function parseJsonArray(v: unknown): any[] {
  if (Array.isArray(v)) return v;
  if (typeof v === "string") {
    try {
      const p = JSON.parse(v);
      return Array.isArray(p) ? p : [];
    } catch {
      return [];
    }
  }
  return [];
}

/** 执行记录行 → API 形状 */
export function executionApi(r: Row) {
  return {
    id: String(r.id),
    batchId: String(r.batch_id || ""),
    testcaseId: String(r.test_case_id || ""),
    deviceId: String(r.device_id || ""),
    appId: String(r.app_id || ""),
    executor: String(r.executor || ""),
    status: String(r.status || "pending"),
    triggerType: String(r.trigger_type || "manual"),
    stepResults: parseJsonArray(r.step_results),
    screenshots: parseJsonArray(r.screenshots),
    log: String(r.log || ""),
    errorMessage: String(r.error_message || ""),
    startTime: String(r.start_time || ""),
    endTime: String(r.end_time || ""),
    duration: Number(r.duration) || 0,
    createdAt: String(r.created_at || ""),
  };
}
