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

/** 查询/写入一律限定项目；projectId 由路由层强制校验，store 层不再提供全局回退。 */
function scopedWhere(projectId: string, idCol = "id"): string {
  return `${idCol}=? AND project_id=?`;
}
function scopedParams(projectId: string, id: string): any[] {
  return [id, projectId];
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
  // FIX-P2-ORPHAN：校验父用例存在（此前可对不存在的 testcaseId 建步骤，产生孤儿数据）
  if (!getScenario(db, projectId, testcaseId)) throw new Error("场景用例不存在");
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
  if (data.originInterfaceId !== undefined) patch.origin_interface_id = String(data.originInterfaceId || "");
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
  const interfaceId = String(data.interfaceId || "");
  if (!projectId) throw new Error("projectId 必填");
  if (!interfaceId) throw new Error("请选择目标接口");
  const interfaceRow = db.prepare("SELECT id FROM api_interfaces WHERE id=? AND project_id=?").get(interfaceId, projectId);
  if (!interfaceRow) throw new Error("目标接口定义不存在");
  const row = insertStep(db, "api_interface_cases", {
    project_id: projectId, name: data.name || "未命名单接口", interface_id: interfaceId,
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
  // FIX-P2-ORPHAN：校验父用例存在（此前可对不存在的 caseId 建步骤）
  if (!getInterfaceCase(db, projectId, caseId)) throw new Error("单接口用例不存在");
  if (role !== "main" && role !== "precondition") throw new Error("非法的步骤角色");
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
  if (data.role !== undefined) {
    // FIX-P2-VALID：role 枚举校验 + main 唯一性校验（此前可把第二个步骤改成 main 绕过前端约束）
    if (data.role !== "main" && data.role !== "precondition") throw new Error("非法的步骤角色");
    if (data.role === "main") {
      const current = getInterfaceStep(db, projectId, stepId);
      if (current) {
        const mainCount = (db.prepare("SELECT COUNT(*) AS n FROM api_interface_case_steps WHERE case_id=? AND role='main' AND id<>?").get(String(current.caseId), stepId) as { n: number }).n;
        if (mainCount > 0) throw new Error("只能有一个 main 步骤");
      }
    }
    patch.role = data.role;
  }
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
function syncStep(db: DatabaseSync, projectId: string, stepId: string, interfaceIdOrFields: string | string[], fieldsMaybe?: string[]) {
  const scenarioStep = getScenarioStep(db, projectId, stepId);
  const step = scenarioStep || getInterfaceStep(db, projectId, stepId);
  if (!step) return null;

  // Keep the old store call shape working for existing integrations while allowing
  // the UI to explicitly select a source interface for every sync operation.
  const selectedInterfaceId = Array.isArray(interfaceIdOrFields) ? step.originInterfaceId : interfaceIdOrFields;
  const fields = Array.isArray(interfaceIdOrFields) ? interfaceIdOrFields : (fieldsMaybe || []);
  if (!selectedInterfaceId) throw new Error("请选择源接口定义");
  const ifaceRow = db.prepare(`SELECT * FROM api_interfaces WHERE ${scopedWhere(projectId)}`).get(...scopedParams(projectId, selectedInterfaceId)) as Record<string, any> | undefined;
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
  const columns = new Set((db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name));
  const patch: Record<string, any> = {
    interface_data: JSON.stringify(nextData),
    sync_fields: JSON.stringify(fields),
    updated_at: now(),
  };
  if (columns.has("origin_interface_id")) patch.origin_interface_id = selectedInterfaceId;
  if (columns.has("last_sync_time")) patch.last_sync_time = now();
  const keys = Object.keys(patch);
  db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k}=?`).join(",")} WHERE ${scopedWhere(projectId)}`)
    .run(...keys.map((k) => patch[k]), ...scopedParams(projectId, stepId));
  // 写同步审计历史
  const ts = now();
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
    syncStep: (projectId: string, stepId: string, interfaceIdOrFields: string | string[], fields?: string[]) => syncStep(db, projectId, stepId, interfaceIdOrFields, fields),
    genericStore: (table: string) => createEntityStore(db, table),
  };
}
