/**
 * AutoTest API 自动化 — 用例与步骤 store
 *
 * 场景用例（api_testcases + api_testcase_steps）与单接口用例
 * （api_interface_cases + api_interface_case_steps）两类并存。
 * 步骤保存 interface_data 快照，接口定义变更不自动覆盖。
 */
import type { DatabaseSync } from "node:sqlite";
import { createId, now } from "../data/db-util.js";
import { createEntityStore } from "./autotest-api-store.js";

function parseJson<T>(raw: any, fallback: T): T {
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw !== "string") return raw as T;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

/** id 全局唯一；projectId 为空时不按项目过滤（兼容前端未传 projectId 的调用） */
function scopedWhere(projectId: string, idCol = "id"): string {
  return projectId ? `${idCol}=? AND project_id=?` : `${idCol}=?`;
}
function scopedParams(projectId: string, id: string): any[] {
  return projectId ? [id, projectId] : [id];
}

function toApi(row: Record<string, any>): any {
  return {
    id: row.id,
    projectId: row.project_id || "",
    name: row.name || "",
    description: row.description || "",
    priority: row.priority || "P2",
    config: parseJson(row.config, {}),
    tags: parseJson(row.tags, []),
    fileIds: parseJson(row.file_ids, []),
    groupId: row.group_id || "",
    interfaceId: row.interface_id || "",
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || "",
  };
}

function toStepApi(row: Record<string, any>): any {
  return {
    id: row.id,
    projectId: row.project_id || "",
    testcaseId: row.testcase_id || "",
    caseId: row.case_id || "",
    name: row.name || "",
    stepOrder: Number(row.step_order) || 0,
    role: row.role || "",
    interfaceData: parseJson(row.interface_data, {}),
    config: parseJson(row.config, {}),
    originInterfaceId: row.origin_interface_id || "",
    syncFields: parseJson(row.sync_fields, []),
    lastSyncTime: row.last_sync_time || "",
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || "",
  };
}

function insertStep(db: DatabaseSync, table: string, row: Record<string, any>): Record<string, any> {
  const allowed = new Set((db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name));
  const ts = now();
  const full: Record<string, any> = { id: createId(), created_at: ts, updated_at: ts, ...row };
  const keys = Object.keys(full).filter((k) => allowed.has(k));
  db.prepare(`INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`)
    .run(...keys.map((k) => full[k]));
  return db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(full.id) as Record<string, any>;
}

// ── 场景用例 ──
function createScenario(db: DatabaseSync, projectId: string, data: Record<string, any>) {
  const row = insertStep(db, "api_testcases", {
    project_id: projectId, name: data.name || "未命名场景", description: data.description || "",
    priority: data.priority || "P2", config: JSON.stringify(data.config || {}),
    tags: JSON.stringify(data.tags || []), file_ids: JSON.stringify(data.fileIds || []),
    group_id: data.groupId || "",
  });
  return toApi(row);
}

function listScenarios(db: DatabaseSync, projectId: string) {
  return (db.prepare("SELECT * FROM api_testcases WHERE project_id=? ORDER BY created_at DESC").all(projectId) as Record<string, any>[]).map(toApi);
}

function getScenario(db: DatabaseSync, projectId: string, id: string) {
  const row = db.prepare(`SELECT * FROM api_testcases WHERE ${scopedWhere(projectId)}`).get(...scopedParams(projectId, id)) as Record<string, any> | undefined;
  return row ? toApi(row) : null;
}

function updateScenario(db: DatabaseSync, projectId: string, id: string, data: Record<string, any>) {
  if (!getScenario(db, projectId, id)) return null;
  const allowed = new Set((db.prepare("PRAGMA table_info(api_testcases)").all() as { name: string }[]).map((c) => c.name));
  const patch: Record<string, any> = { updated_at: now() };
  const map: Record<string, string> = { name: "name", description: "description", priority: "priority", groupId: "group_id" };
  for (const [k, col] of Object.entries(map)) if (data[k] !== undefined && allowed.has(col)) patch[col] = data[k];
  if (data.config !== undefined) patch.config = JSON.stringify(data.config);
  if (data.tags !== undefined) patch.tags = JSON.stringify(data.tags);
  if (data.fileIds !== undefined) patch.file_ids = JSON.stringify(data.fileIds);
  const keys = Object.keys(patch);
  db.prepare(`UPDATE api_testcases SET ${keys.map((k) => `${k}=?`).join(",")} WHERE ${scopedWhere(projectId)}`)
    .run(...keys.map((k) => patch[k]), ...scopedParams(projectId, id));
  return getScenario(db, projectId, id);
}

function removeScenario(db: DatabaseSync, projectId: string, id: string) {
  const steps = listScenarioSteps(db, projectId, id);
  const delStep = db.prepare("DELETE FROM api_testcase_steps WHERE id=?");
  for (const s of steps) delStep.run(s.id);
  return db.prepare(`DELETE FROM api_testcases WHERE ${scopedWhere(projectId)}`).run(...scopedParams(projectId, id)).changes > 0;
}

function addScenarioStep(db: DatabaseSync, projectId: string, testcaseId: string, name: string, interfaceData: any, originInterfaceId = "") {
  const steps = listScenarioSteps(db, projectId, testcaseId);
  const row = insertStep(db, "api_testcase_steps", {
    project_id: projectId, testcase_id: testcaseId, name, step_order: steps.length,
    interface_data: JSON.stringify(interfaceData), config: "{}",
    origin_interface_id: originInterfaceId, sync_fields: "[]", last_sync_time: "",
  });
  return toStepApi(row);
}

function listScenarioSteps(db: DatabaseSync, projectId: string, testcaseId: string) {
  return (db.prepare(`SELECT * FROM api_testcase_steps WHERE ${scopedWhere(projectId, "testcase_id")} ORDER BY step_order ASC`).all(...scopedParams(projectId, testcaseId)) as Record<string, any>[]).map(toStepApi);
}

function getScenarioStep(db: DatabaseSync, projectId: string, stepId: string) {
  const row = db.prepare(`SELECT * FROM api_testcase_steps WHERE ${scopedWhere(projectId)}`).get(...scopedParams(projectId, stepId)) as Record<string, any> | undefined;
  return row ? toStepApi(row) : null;
}

function updateScenarioStep(db: DatabaseSync, projectId: string, stepId: string, data: Record<string, any>) {
  if (!getScenarioStep(db, projectId, stepId)) return null;
  const patch: Record<string, any> = { updated_at: now() };
  if (data.name !== undefined) patch.name = data.name;
  if (data.interfaceData !== undefined) patch.interface_data = JSON.stringify(data.interfaceData);
  if (data.syncFields !== undefined) patch.sync_fields = JSON.stringify(data.syncFields);
  const keys = Object.keys(patch);
  db.prepare(`UPDATE api_testcase_steps SET ${keys.map((k) => `${k}=?`).join(",")} WHERE ${scopedWhere(projectId)}`)
    .run(...keys.map((k) => patch[k]), ...scopedParams(projectId, stepId));
  return getScenarioStep(db, projectId, stepId);
}

function removeScenarioStep(db: DatabaseSync, projectId: string, stepId: string) {
  return db.prepare(`DELETE FROM api_testcase_steps WHERE ${scopedWhere(projectId)}`).run(...scopedParams(projectId, stepId)).changes > 0;
}

// ── 单接口用例 ──
function createInterfaceCase(db: DatabaseSync, projectId: string, data: Record<string, any>) {
  const row = insertStep(db, "api_interface_cases", {
    project_id: projectId, name: data.name || "未命名单接口", interface_id: data.interfaceId || "",
    priority: data.priority || "P2", config: JSON.stringify(data.config || {}),
  });
  return toApi(row);
}

function listInterfaceCases(db: DatabaseSync, projectId: string) {
  return (db.prepare("SELECT * FROM api_interface_cases WHERE project_id=? ORDER BY created_at DESC").all(projectId) as Record<string, any>[]).map(toApi);
}

function getInterfaceCase(db: DatabaseSync, projectId: string, id: string) {
  const row = db.prepare(`SELECT * FROM api_interface_cases WHERE ${scopedWhere(projectId)}`).get(...scopedParams(projectId, id)) as Record<string, any> | undefined;
  return row ? toApi(row) : null;
}

function removeInterfaceCase(db: DatabaseSync, projectId: string, id: string) {
  const steps = listInterfaceSteps(db, projectId, id);
  const delStep = db.prepare("DELETE FROM api_interface_case_steps WHERE id=?");
  for (const s of steps) delStep.run(s.id);
  return db.prepare(`DELETE FROM api_interface_cases WHERE ${scopedWhere(projectId)}`).run(...scopedParams(projectId, id)).changes > 0;
}

function addInterfaceStep(db: DatabaseSync, projectId: string, caseId: string, role: "main" | "precondition", interfaceData: string, originInterfaceId = "") {
  if (role === "main") {
    const mainCount = (db.prepare("SELECT COUNT(*) AS n FROM api_interface_case_steps WHERE case_id=? AND role='main'").get(caseId) as { n: number }).n;
    if (mainCount > 0) throw new Error("只能有一个 main 步骤");
  }
  const steps = listInterfaceSteps(db, projectId, caseId);
  const row = insertStep(db, "api_interface_case_steps", {
    project_id: projectId, case_id: caseId, role, step_order: steps.length,
    interface_data: typeof interfaceData === "string" ? interfaceData : JSON.stringify(interfaceData),
    config: "{}", origin_interface_id: originInterfaceId, sync_fields: "[]",
  });
  return toStepApi(row);
}

function listInterfaceSteps(db: DatabaseSync, projectId: string, caseId: string) {
  return (db.prepare(`SELECT * FROM api_interface_case_steps WHERE ${scopedWhere(projectId, "case_id")} ORDER BY step_order ASC`).all(...scopedParams(projectId, caseId)) as Record<string, any>[]).map(toStepApi);
}

function getInterfaceStep(db: DatabaseSync, projectId: string, stepId: string) {
  const row = db.prepare(`SELECT * FROM api_interface_case_steps WHERE ${scopedWhere(projectId)}`).get(...scopedParams(projectId, stepId)) as Record<string, any> | undefined;
  return row ? toStepApi(row) : null;
}

function updateInterfaceStep(db: DatabaseSync, projectId: string, stepId: string, data: Record<string, any>) {
  const patch: Record<string, any> = { updated_at: now() };
  if (data.interfaceData !== undefined) patch.interface_data = JSON.stringify(data.interfaceData);
  if (data.role !== undefined) patch.role = data.role;
  if (data.syncFields !== undefined) patch.sync_fields = JSON.stringify(data.syncFields);
  const keys = Object.keys(patch);
  db.prepare(`UPDATE api_interface_case_steps SET ${keys.map((k) => `${k}=?`).join(",")} WHERE ${scopedWhere(projectId)}`)
    .run(...keys.map((k) => patch[k]), ...scopedParams(projectId, stepId));
  return getInterfaceStep(db, projectId, stepId);
}

function removeInterfaceStep(db: DatabaseSync, projectId: string, stepId: string) {
  return db.prepare(`DELETE FROM api_interface_case_steps WHERE ${scopedWhere(projectId)}`).run(...scopedParams(projectId, stepId)).changes > 0;
}

// ── 同步：接口定义 → 步骤快照（显式触发，字段白名单） ──
function syncStep(db: DatabaseSync, projectId: string, stepId: string, fields: string[]) {
  const scenarioStep = getScenarioStep(db, projectId, stepId);
  const step = scenarioStep || getInterfaceStep(db, projectId, stepId);
  if (!step) return null;
  const originId = step.originInterfaceId;
  if (!originId) throw new Error("步骤未关联接口定义，无法同步");
  const ifaceRow = db.prepare(`SELECT * FROM api_interfaces WHERE ${scopedWhere(projectId)}`).get(...scopedParams(projectId, originId)) as Record<string, any> | undefined;
  if (!ifaceRow) throw new Error("关联的接口定义不存在");

  const allowed = new Set(["method", "url", "headers", "params", "body"]);
  const source: Record<string, any> = {
    method: ifaceRow.method,
    url: ifaceRow.url,
    headers: parseJson(ifaceRow.headers, []),
    params: parseJson(ifaceRow.params, []),
    body: parseJson(ifaceRow.body, {}),
  };
  const oldData = { ...step.interfaceData };
  const nextData = { ...oldData };
  for (const field of fields) {
    if (allowed.has(field) && field in source) nextData[field] = source[field];
  }

  const table = scenarioStep ? "api_testcase_steps" : "api_interface_case_steps";
  const ts = now();
  db.prepare(`UPDATE ${table} SET interface_data=?, sync_fields=?, last_sync_time=?, updated_at=? WHERE ${scopedWhere(projectId)}`)
    .run(JSON.stringify(nextData), JSON.stringify(fields), ts, ts, ...scopedParams(projectId, stepId));
  // 写同步审计历史
  db.prepare(`INSERT INTO api_sync_history (id, project_id, config_id, old_data, new_data, created_at, updated_at) VALUES (?,?,?,?,?,?,?)`)
    .run(createId(), projectId, stepId, JSON.stringify(oldData), JSON.stringify(nextData), ts, ts);

  return table === "api_testcase_steps" ? getScenarioStep(db, projectId, stepId) : getInterfaceStep(db, projectId, stepId);
}

export function createCaseStore(db: DatabaseSync) {
  return {
    // ── 场景用例 ──
    createScenario: (projectId: string, data: Record<string, any>) => createScenario(db, projectId, data),
    listScenarios: (projectId: string) => listScenarios(db, projectId),
    getScenario: (projectId: string, id: string) => getScenario(db, projectId, id),
    updateScenario: (projectId: string, id: string, data: Record<string, any>) => updateScenario(db, projectId, id, data),
    removeScenario: (projectId: string, id: string) => removeScenario(db, projectId, id),
    addScenarioStep: (projectId: string, testcaseId: string, name: string, interfaceData: any, originInterfaceId = "") => addScenarioStep(db, projectId, testcaseId, name, interfaceData, originInterfaceId),
    listScenarioSteps: (projectId: string, testcaseId: string) => listScenarioSteps(db, projectId, testcaseId),
    getScenarioStep: (projectId: string, stepId: string) => getScenarioStep(db, projectId, stepId),
    updateScenarioStep: (projectId: string, stepId: string, data: Record<string, any>) => updateScenarioStep(db, projectId, stepId, data),
    removeScenarioStep: (projectId: string, stepId: string) => removeScenarioStep(db, projectId, stepId),
    // ── 单接口用例 ──
    createInterfaceCase: (projectId: string, data: Record<string, any>) => createInterfaceCase(db, projectId, data),
    listInterfaceCases: (projectId: string) => listInterfaceCases(db, projectId),
    getInterfaceCase: (projectId: string, id: string) => getInterfaceCase(db, projectId, id),
    removeInterfaceCase: (projectId: string, id: string) => removeInterfaceCase(db, projectId, id),
    addInterfaceStep: (projectId: string, caseId: string, role: "main" | "precondition", interfaceData: string, originInterfaceId = "") => addInterfaceStep(db, projectId, caseId, role, interfaceData, originInterfaceId),
    listInterfaceSteps: (projectId: string, caseId: string) => listInterfaceSteps(db, projectId, caseId),
    getInterfaceStep: (projectId: string, stepId: string) => getInterfaceStep(db, projectId, stepId),
    updateInterfaceStep: (projectId: string, stepId: string, data: Record<string, any>) => updateInterfaceStep(db, projectId, stepId, data),
    removeInterfaceStep: (projectId: string, stepId: string) => removeInterfaceStep(db, projectId, stepId),
    // ── 同步 ──
    syncStep: (projectId: string, stepId: string, fields: string[]) => syncStep(db, projectId, stepId, fields),
    genericStore: (table: string) => createEntityStore(db, table),
  };
}
