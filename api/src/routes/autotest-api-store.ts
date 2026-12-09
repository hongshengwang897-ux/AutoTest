/**
 * AutoTest API 自动化 — 通用实体 CRUD store
 *
 * 与 Express 解耦，便于用内存 SQLite 单测。
 * 按实体白名单限制列，按 project_id 隔离，JSON 字段读写自动展开/压缩。
 */
import type { DatabaseSync } from "node:sqlite";
import { createId, now } from "../data/db-util.js";

/** 各表的 JSON 字段（读取时 JSON.parse，写入时 JSON.stringify） */
const JSON_FIELDS: Record<string, string[]> = {
  api_interfaces: ["headers", "params", "path_params", "body", "sql_params", "constraints", "file_ids", "setup_hooks", "teardown_hooks", "variables", "validators", "extract", "extract_meta"],
  api_testcases: ["config", "tags", "file_ids"],
  api_testcase_steps: ["interface_data", "config", "sync_fields"],
  api_interface_cases: ["config"],
  api_interface_case_steps: ["interface_data", "config", "sync_fields"],
  api_sync_configs: ["sync_fields", "sync_trigger"],
  api_sync_history: ["old_data", "new_data"],
  api_task_suites: [],
  api_task_suite_cases: [],
  api_reports: ["summary"],
  api_report_details: ["request", "response", "validators", "extracted_variables"],
  api_db_configs: ["connection_params"],
  // SP3 UI 自动化表
  ui_pages: [],
  ui_elements: [],
  ui_page_steps: ["flow_data", "file_ids"],
  ui_page_step_details: ["ope_value"],
  ui_testcases: ["front_custom", "front_sql", "posterior_sql", "parametrize", "file_ids"],
  ui_case_step_details: ["case_data", "case_cache_data", "case_cache_ass", "result_data"],
  ui_env_configs: ["mysql_config", "extra_config"],
  ui_actuators: ["supported_browsers", "labels"],
  ui_batch_executions: [],
  ui_executions: ["environment", "step_results", "screenshots", "trace_data"],
  // SP4 AI 表
  ai_llm_configs: [],
  ai_prompts: [],
  ai_chat_sessions: [],
  ai_chat_messages: ["metadata"],
  // APP 自动化表
  app_devices: [],
  app_apps: [],
  app_modules: [],
  app_testcases: ["tags"],
  app_case_steps: [],
  app_executions: ["step_results", "screenshots"],
};

const BOOLEAN_FIELDS: Record<string, string[]> = {
  api_global_headers: ["is_enabled"],
  api_env_variables: ["is_sensitive"],
  api_db_configs: ["is_active"],
  api_functions: ["is_active"],
  api_task_suites: ["fail_fast"],
  // SP4 AI 表
  ai_llm_configs: ["supports_vision", "enable_streaming", "is_active"],
  ai_prompts: ["is_active"],
  api_report_details: ["success"],
  // SP3 UI 自动化表
  ui_elements: ["is_iframe"],
  ui_env_configs: ["is_default", "db_c_status", "db_rud_status"],
  ui_actuators: ["supports_headed", "supports_headless", "is_open"],
  ui_public_data: ["is_enabled"],
  ui_auth_states: ["is_active"],
  ui_page_steps: [],
  // APP 自动化表
  app_devices: ["is_online"],
  app_apps: ["is_active"],
  app_modules: [],
  app_testcases: [],
  app_case_steps: [],
  app_executions: [],
};

const camel = (s: string) => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
const snake = (s: string) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

export function createEntityStore<T extends { id: string } = any>(db: DatabaseSync, table: string) {
  const jsonFields = JSON_FIELDS[table] || [];
  const boolFields = BOOLEAN_FIELDS[table] || [];

  const expand = (row: Record<string, any>): T => {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(row)) out[camel(k)] = v;
    for (const f of jsonFields) {
      try { out[camel(f)] = typeof row[f] === "string" ? JSON.parse(row[f]) : row[f]; }
      // FIX-P2-JSON：解析失败时保留原始字符串（此前静默替换为 {}，用户数据被"吃掉"且前端可能把
      // {} 当 React child 渲染导致整页崩溃）；前端渲染层同时加了对象/字符串守卫。
      catch { out[camel(f)] = row[f]; }
    }
    for (const f of boolFields) out[camel(f)] = !!row[f];
    return out as T;
  };

  const compact = (data: Record<string, any>): Record<string, any> => {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(data)) if (v !== undefined) out[snake(k)] = v;
    for (const f of jsonFields) if (f in out && typeof out[f] !== "string") out[f] = JSON.stringify(out[f]);
    for (const f of boolFields) if (f in out) out[f] = out[f] ? 1 : 0;
    return out;
  };

  const cols = () => (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);

  return {
    list(projectId: string, extra?: Record<string, string>): { items: T[]; total: number } {
      const allowed = new Set(cols());
      let rows = db.prepare(`SELECT * FROM ${table} WHERE project_id=?`).all(projectId) as Record<string, any>[];
      // FIX-P2-PAGING：支持服务端分页并对参数做钳制（此前 page/pageSize 被完全忽略，负数/超大值无校验）
      const pageRaw = Number(extra?.page);
      const pageSizeRaw = Number(extra?.pageSize ?? (extra as any)?.limit);
      const hasPaging = extra?.page !== undefined || extra?.pageSize !== undefined || (extra as any)?.limit !== undefined;
      if (extra) {
        // 只对「真实存在的列」做等值过滤；非列名 key（page/pageSize 等分页参数）忽略，
        // 否则 every 遇到非列 key 会判 false 而清空整个结果集（表现为列表"看不出来"）。
        const filterEntries = Object.entries(extra).filter(([k]) => allowed.has(snake(k)));
        rows = rows.filter((r) => filterEntries.every(([k, v]) => String(r[snake(k)]) === v));
      }
      let items = rows.map(expand).sort((a: any, b: any) => (a.sortOrder || 0) - (b.sortOrder || 0));
      const total = items.length;
      if (hasPaging) {
        const page = Math.max(1, Math.floor(Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1));
        const pageSize = Math.min(500, Math.max(1, Math.floor(Number.isFinite(pageSizeRaw) && pageSizeRaw > 0 ? pageSizeRaw : 50)));
        items = items.slice((page - 1) * pageSize, page * pageSize);
      }
      return { items, total };
    },
    get(projectId: string, id: string): T | null {
      // 详情读取也必须限定项目；list 的空 projectId 兼容不影响通用 CRUD。
      if (!projectId) return null;
      const row = db.prepare(`SELECT * FROM ${table} WHERE id=? AND project_id=?`).get(id, projectId);
      return row ? expand(row as Record<string, any>) : null;
    },
    create(data: Record<string, any>): T {
      const allowed = new Set(cols());
      const ts = now();
      // FIX-P2-ID：先展开客户端数据、再写入服务端字段——此前 `{id: createId(), ...data}` 的展开顺序
      // 允许客户端用 body.id/created_at 覆盖主键与时间戳（撞 UNIQUE 时返回笼统 500）
      const row: Record<string, any> = {
        ...compact(data),
        id: createId(),
        project_id: String(data.projectId || data.project_id || ""),
        created_at: ts,
        updated_at: ts,
      };
      const keys = Object.keys(row).filter((k) => allowed.has(k));
      const sql = `INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`;
      db.prepare(sql).run(...keys.map((k) => row[k]));
      return expand(db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(row.id) as Record<string, any>);
    },
    update(projectId: string, id: string, data: Record<string, any>): T | null {
      if (!this.get(projectId, id)) return null;
      const allowed = new Set(cols());
      const patch: Record<string, any> = { ...compact(data), updated_at: now() };
      const keys = Object.keys(patch).filter((k) => allowed.has(k) && k !== "id" && k !== "project_id");
      if (!keys.length) return this.get(projectId, id);
      if (!projectId) return null;
      const params = [...keys.map((k) => patch[k]), id, projectId];
      db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k}=?`).join(",")} WHERE id=? AND project_id=?`).run(...params);
      return this.get(projectId, id);
    },
    remove(projectId: string, id: string): boolean {
      if (!projectId) return false;
      const result = db.prepare(`DELETE FROM ${table} WHERE id=? AND project_id=?`).run(id, projectId);
      return result.changes > 0;
    },
  };
}
