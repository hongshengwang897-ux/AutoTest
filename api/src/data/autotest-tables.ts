/**
 * AutoTest 改造 — 全部新表的幂等建表定义
 *
 * 所有新表统一包含：id / project_id / source_id / source_table / created_at / updated_at
 * JSON 字段以 TEXT 存储；布尔字段以 INTEGER 存储。
 * 由 api/src/data/db.ts 在旧表建完后调用 createAutotestTables(db)。
 */
import type { DatabaseSync } from "node:sqlite";

export const AUTOTEST_TABLES = [
  "projects", "api_env_variables", "api_global_headers", "api_db_configs", "api_functions",
  "api_tags", "api_case_groups", "api_modules", "api_interfaces", "api_testcases",
  "api_testcase_steps", "api_interface_cases", "api_interface_case_steps", "api_sync_configs",
  "api_sync_history", "api_task_suites", "api_task_suite_cases", "api_task_executions",
  "api_task_case_results", "api_reports", "api_report_details", "ui_modules", "ui_pages",
  "ui_elements", "ui_page_steps", "ui_page_step_details", "ui_testcases", "ui_case_step_details",
  "ui_public_data", "ui_env_configs", "ui_auth_states", "ui_actuators", "ui_batch_executions",
  "ui_executions", "ai_llm_configs", "ai_prompts", "ai_chat_sessions", "ai_chat_messages", "ai_token_usage",
  "scheduled_tasks", "task_executions",
  "testcase_modules", "testcases", "testcase_steps", "test_suites", "test_suite_cases",
  "app_devices", "app_apps", "app_modules", "app_testcases", "app_case_steps", "app_executions",
  // P3 新增模块
  "requirement_documents", "requirement_modules", "review_reports", "review_issues",
  "knowledge_bases", "knowledge_documents", "knowledge_chunks", "knowledge_query_logs",
  "mcp_configs", "mcp_tools", "mcp_hitl_requests",
  "skills", "skill_executions",
] as const;

const COMMON = `id TEXT PRIMARY KEY, project_id TEXT DEFAULT '', source_id TEXT DEFAULT '', source_table TEXT DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL`;

const STATEMENTS: string[] = [
  // ── 共享层 ──
  `CREATE TABLE IF NOT EXISTS projects (${COMMON}, name TEXT NOT NULL UNIQUE, description TEXT DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS api_env_variables (${COMMON}, environment_id TEXT DEFAULT '', name TEXT NOT NULL, value TEXT DEFAULT '', type TEXT DEFAULT 'string', description TEXT DEFAULT '', is_sensitive INTEGER DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS api_global_headers (${COMMON}, name TEXT NOT NULL, value TEXT DEFAULT '', description TEXT DEFAULT '', is_enabled INTEGER DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS api_db_configs (${COMMON}, name TEXT NOT NULL, db_type TEXT DEFAULT 'mysql', host TEXT DEFAULT '', port INTEGER DEFAULT 3306, username TEXT DEFAULT '', password TEXT DEFAULT '', database TEXT DEFAULT '', charset TEXT DEFAULT 'utf8mb4', is_active INTEGER DEFAULT 1, connection_params TEXT DEFAULT '{}')`,
  `CREATE TABLE IF NOT EXISTS api_functions (${COMMON}, name TEXT NOT NULL, code TEXT DEFAULT '', description TEXT DEFAULT '', is_active INTEGER DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS api_tags (${COMMON}, name TEXT NOT NULL, color TEXT DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS api_case_groups (${COMMON}, name TEXT NOT NULL, parent_id TEXT DEFAULT '', sort_order INTEGER DEFAULT 0)`,

  // ── 接口自动化 ──
  `CREATE TABLE IF NOT EXISTS api_modules (${COMMON}, name TEXT NOT NULL, parent_id TEXT DEFAULT '', level INTEGER DEFAULT 1, sort_order INTEGER DEFAULT 0, description TEXT DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS api_interfaces (${COMMON}, module_id TEXT DEFAULT '', name TEXT NOT NULL, type TEXT DEFAULT 'http', method TEXT DEFAULT 'GET', url TEXT DEFAULT '', headers TEXT DEFAULT '[]', params TEXT DEFAULT '[]', path_params TEXT DEFAULT '[]', body TEXT DEFAULT '{}', sql_method TEXT DEFAULT '', sql TEXT DEFAULT '', sql_params TEXT DEFAULT '[]', sql_size INTEGER DEFAULT 0, status TEXT DEFAULT '', constraints TEXT DEFAULT '{}', file_ids TEXT DEFAULT '[]', setup_hooks TEXT DEFAULT '[]', teardown_hooks TEXT DEFAULT '[]', variables TEXT DEFAULT '{}', validators TEXT DEFAULT '[]', extract TEXT DEFAULT '{}', extract_meta TEXT DEFAULT '{}')`,
  `CREATE TABLE IF NOT EXISTS api_testcases (${COMMON}, group_id TEXT DEFAULT '', name TEXT NOT NULL, description TEXT DEFAULT '', priority TEXT DEFAULT 'P2', config TEXT DEFAULT '{}', tags TEXT DEFAULT '[]', file_ids TEXT DEFAULT '[]')`,
  `CREATE TABLE IF NOT EXISTS api_testcase_steps (${COMMON}, testcase_id TEXT DEFAULT '', step_order INTEGER DEFAULT 0, name TEXT DEFAULT '', interface_data TEXT DEFAULT '{}', config TEXT DEFAULT '{}', origin_interface_id TEXT DEFAULT '', sync_fields TEXT DEFAULT '[]', last_sync_time TEXT DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS api_interface_cases (${COMMON}, interface_id TEXT DEFAULT '', name TEXT NOT NULL, priority TEXT DEFAULT 'P2', config TEXT DEFAULT '{}')`,
  `CREATE TABLE IF NOT EXISTS api_interface_case_steps (${COMMON}, case_id TEXT DEFAULT '', role TEXT DEFAULT 'main', step_order INTEGER DEFAULT 0, interface_data TEXT DEFAULT '{}', config TEXT DEFAULT '{}', origin_interface_id TEXT DEFAULT '', sync_fields TEXT DEFAULT '[]')`,
  `CREATE TABLE IF NOT EXISTS api_sync_configs (${COMMON}, interface_id TEXT DEFAULT '', testcase_id TEXT DEFAULT '', step_id TEXT DEFAULT '', sync_fields TEXT DEFAULT '[]', sync_mode TEXT DEFAULT 'manual', sync_trigger TEXT DEFAULT '{}')`,
  `CREATE TABLE IF NOT EXISTS api_sync_history (${COMMON}, config_id TEXT DEFAULT '', old_data TEXT DEFAULT '{}', new_data TEXT DEFAULT '{}')`,
  `CREATE TABLE IF NOT EXISTS api_task_suites (${COMMON}, name TEXT NOT NULL, description TEXT DEFAULT '', fail_fast INTEGER DEFAULT 0, priority TEXT DEFAULT 'P2')`,
  `CREATE TABLE IF NOT EXISTS api_task_suite_cases (${COMMON}, suite_id TEXT DEFAULT '', case_type TEXT DEFAULT 'scenario', testcase_id TEXT DEFAULT '', interface_case_id TEXT DEFAULT '', step_order INTEGER DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS api_task_executions (${COMMON}, suite_id TEXT DEFAULT '', status TEXT DEFAULT 'pending', environment_id TEXT DEFAULT '', start_time TEXT DEFAULT '', end_time TEXT DEFAULT '', total_count INTEGER DEFAULT 0, success_count INTEGER DEFAULT 0, fail_count INTEGER DEFAULT 0, error_count INTEGER DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS api_task_case_results (${COMMON}, execution_id TEXT DEFAULT '', case_type TEXT DEFAULT 'scenario', case_id TEXT DEFAULT '', status TEXT DEFAULT 'pending', start_time TEXT DEFAULT '', end_time TEXT DEFAULT '', error_message TEXT DEFAULT '', report_id TEXT DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS api_reports (${COMMON}, name TEXT DEFAULT '', status TEXT DEFAULT 'success', total_count INTEGER DEFAULT 0, passed_count INTEGER DEFAULT 0, failed_count INTEGER DEFAULT 0, duration INTEGER DEFAULT 0, start_time TEXT DEFAULT '', summary TEXT DEFAULT '{}', testcase_id TEXT DEFAULT '', environment_id TEXT DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS api_report_details (${COMMON}, report_id TEXT DEFAULT '', step_id TEXT DEFAULT '', success INTEGER DEFAULT 1, elapsed INTEGER DEFAULT 0, request TEXT DEFAULT '{}', response TEXT DEFAULT '{}', validators TEXT DEFAULT '[]', extracted_variables TEXT DEFAULT '{}', attachment TEXT DEFAULT '')`,

  // ── UI 自动化 ──
  `CREATE TABLE IF NOT EXISTS ui_modules (${COMMON}, name TEXT NOT NULL, parent_id TEXT DEFAULT '', level INTEGER DEFAULT 1, sort_order INTEGER DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS ui_pages (${COMMON}, module_id TEXT DEFAULT '', name TEXT NOT NULL, url TEXT DEFAULT '', description TEXT DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS ui_elements (${COMMON}, page_id TEXT DEFAULT '', name TEXT NOT NULL, locator_type TEXT DEFAULT 'css', locator_value TEXT DEFAULT '', locator_index INTEGER DEFAULT 0, backup_1_type TEXT DEFAULT '', backup_1_value TEXT DEFAULT '', backup_1_index INTEGER DEFAULT 0, backup_2_type TEXT DEFAULT '', backup_2_value TEXT DEFAULT '', backup_2_index INTEGER DEFAULT 0, wait_time INTEGER DEFAULT 0, is_iframe INTEGER DEFAULT 0, iframe_locator TEXT DEFAULT '', description TEXT DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS ui_page_steps (${COMMON}, page_id TEXT DEFAULT '', module_id TEXT DEFAULT '', name TEXT NOT NULL, description TEXT DEFAULT '', run_flow TEXT DEFAULT '', flow_data TEXT DEFAULT '{}', auth_state_id TEXT DEFAULT '', file_ids TEXT DEFAULT '[]', status INTEGER DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS ui_page_step_details (${COMMON}, page_step_id TEXT DEFAULT '', step_type INTEGER DEFAULT 0, element_id TEXT DEFAULT '', step_sort INTEGER DEFAULT 0, ope_key TEXT DEFAULT '', ope_value TEXT DEFAULT '{}', sql_execute TEXT DEFAULT '', custom TEXT DEFAULT '', condition_value TEXT DEFAULT '', func TEXT DEFAULT '', description TEXT DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS ui_testcases (${COMMON}, module_id TEXT DEFAULT '', env_config_id TEXT DEFAULT '', name TEXT NOT NULL, description TEXT DEFAULT '', level TEXT DEFAULT 'P2', status TEXT DEFAULT 'draft', front_custom TEXT DEFAULT '{}', front_sql TEXT DEFAULT '{}', posterior_sql TEXT DEFAULT '{}', parametrize TEXT DEFAULT '[]', case_flow TEXT DEFAULT '', file_ids TEXT DEFAULT '[]')`,
  `CREATE TABLE IF NOT EXISTS ui_case_step_details (${COMMON}, test_case_id TEXT DEFAULT '', page_step_id TEXT DEFAULT '', case_sort INTEGER DEFAULT 0, case_data TEXT DEFAULT '{}', case_cache_data TEXT DEFAULT '{}', case_cache_ass TEXT DEFAULT '{}', switch_step_open_url TEXT DEFAULT '', error_retry INTEGER DEFAULT 0, status TEXT DEFAULT 'pending', error_message TEXT DEFAULT '', result_data TEXT DEFAULT '{}')`,
  `CREATE TABLE IF NOT EXISTS ui_public_data (${COMMON}, type INTEGER DEFAULT 0, key TEXT NOT NULL, value TEXT DEFAULT '', is_enabled INTEGER DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS ui_env_configs (${COMMON}, name TEXT NOT NULL, base_url TEXT DEFAULT '', is_default INTEGER DEFAULT 0, db_c_status INTEGER DEFAULT 0, db_rud_status INTEGER DEFAULT 0, db_type TEXT DEFAULT 'mysql', mysql_config TEXT DEFAULT '{}', extra_config TEXT DEFAULT '{}')`,
  `CREATE TABLE IF NOT EXISTS ui_auth_states (${COMMON}, env_config_id TEXT DEFAULT '', name TEXT NOT NULL, state_json TEXT DEFAULT '{}', is_active INTEGER DEFAULT 1, description TEXT DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS ui_actuators (${COMMON}, name TEXT NOT NULL, supported_browsers TEXT DEFAULT '["chromium"]', default_browser TEXT DEFAULT 'chromium', supports_headed INTEGER DEFAULT 1, supports_headless INTEGER DEFAULT 1, max_slots INTEGER DEFAULT 1, busy_slots INTEGER DEFAULT 0, is_open INTEGER DEFAULT 1, version TEXT DEFAULT '', labels TEXT DEFAULT '[]', os TEXT DEFAULT '', last_heartbeat TEXT DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS ui_batch_executions (${COMMON}, name TEXT DEFAULT '', total_cases INTEGER DEFAULT 0, passed_cases INTEGER DEFAULT 0, failed_cases INTEGER DEFAULT 0, status INTEGER DEFAULT 0, trigger_type TEXT DEFAULT 'manual', actuator_id TEXT DEFAULT '', start_time TEXT DEFAULT '', end_time TEXT DEFAULT '', duration INTEGER DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS ui_executions (${COMMON}, batch_id TEXT DEFAULT '', test_case_id TEXT DEFAULT '', executor TEXT DEFAULT '', status INTEGER DEFAULT 0, trigger_type TEXT DEFAULT 'manual', environment TEXT DEFAULT '{}', step_results TEXT DEFAULT '[]', screenshots TEXT DEFAULT '[]', video_path TEXT DEFAULT '', trace_path TEXT DEFAULT '', trace_data TEXT DEFAULT '{}', log TEXT DEFAULT '', error_message TEXT DEFAULT '', start_time TEXT DEFAULT '', end_time TEXT DEFAULT '', duration INTEGER DEFAULT 0)`,

  // ── AI 层 ──
  `CREATE TABLE IF NOT EXISTS ai_llm_configs (${COMMON}, name TEXT NOT NULL, provider TEXT DEFAULT 'openai_compatible', api_url TEXT DEFAULT '', api_key TEXT DEFAULT '', model TEXT DEFAULT '', system_prompt TEXT DEFAULT '', supports_vision INTEGER DEFAULT 0, context_limit INTEGER DEFAULT 8192, request_timeout INTEGER DEFAULT 60000, max_retries INTEGER DEFAULT 2, enable_streaming INTEGER DEFAULT 1, is_active INTEGER DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS ai_prompts (${COMMON}, name TEXT NOT NULL, type TEXT DEFAULT 'general', content TEXT DEFAULT '', is_active INTEGER DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS ai_chat_sessions (${COMMON}, title TEXT DEFAULT '', module_key TEXT DEFAULT '', token_used INTEGER DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS ai_chat_messages (${COMMON}, session_id TEXT DEFAULT '', role TEXT DEFAULT 'human', content TEXT DEFAULT '', metadata TEXT DEFAULT '{}')`,
  // Token 用量独立记录（session_id 存字符串不依赖外键，删除会话不影响统计）
  `CREATE TABLE IF NOT EXISTS ai_token_usage (${COMMON}, config_id TEXT DEFAULT '', session_id TEXT DEFAULT '', module_key TEXT DEFAULT '', input_tokens INTEGER DEFAULT 0, output_tokens INTEGER DEFAULT 0, total_tokens INTEGER DEFAULT 0)`,

  // ── 任务中心（定时任务配置 + 执行记录）──
  `CREATE TABLE IF NOT EXISTS scheduled_tasks (${COMMON}, name TEXT NOT NULL, description TEXT DEFAULT '', module TEXT DEFAULT 'ui_automation', execution_target TEXT DEFAULT 'actuator', test_suite_id TEXT DEFAULT '', ui_testcase_ids TEXT DEFAULT '[]', actuator_id TEXT DEFAULT '', environment_id TEXT DEFAULT '', schedule_type TEXT DEFAULT 'daily', once_datetime TEXT DEFAULT '', daily_time TEXT DEFAULT '', weekly_days TEXT DEFAULT '[]', weekly_time TEXT DEFAULT '', hourly_minute INTEGER DEFAULT 0, retry_enabled INTEGER DEFAULT 0, retry_count INTEGER DEFAULT 3, retry_interval INTEGER DEFAULT 2, auto_heal_enabled INTEGER DEFAULT 0, heal_case_limit INTEGER DEFAULT 5, status TEXT DEFAULT 'disabled', last_run_at TEXT DEFAULT '', next_run_at TEXT DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS task_executions (${COMMON}, task_id TEXT DEFAULT '', execution_id TEXT DEFAULT '', trigger_type TEXT DEFAULT 'scheduled', status TEXT DEFAULT 'running', test_status TEXT DEFAULT 'pending', batch_id TEXT DEFAULT '', suite_execution_id TEXT DEFAULT '', report_id TEXT DEFAULT '', started_at TEXT DEFAULT '', finished_at TEXT DEFAULT '', duration TEXT DEFAULT '', log TEXT DEFAULT '', error_message TEXT DEFAULT '')`,

  // ── 测试用例管理（功能用例）──
  `CREATE TABLE IF NOT EXISTS testcase_modules (${COMMON}, name TEXT NOT NULL, parent_id TEXT DEFAULT '', level INTEGER DEFAULT 1, sort_order INTEGER DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS testcases (${COMMON}, module_id TEXT DEFAULT '', name TEXT NOT NULL, precondition TEXT DEFAULT '', level TEXT DEFAULT 'P2', test_type TEXT DEFAULT 'functional', review_status TEXT DEFAULT 'pending_review', notes TEXT DEFAULT '', ui_testcase_id TEXT DEFAULT '', display_no INTEGER DEFAULT 0, creator TEXT DEFAULT 'admin')`,
  `CREATE TABLE IF NOT EXISTS testcase_steps (${COMMON}, testcase_id TEXT DEFAULT '', step_number INTEGER DEFAULT 1, description TEXT DEFAULT '', expected_result TEXT DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS test_suites (${COMMON}, name TEXT NOT NULL, description TEXT DEFAULT '', max_concurrent_tasks INTEGER DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS test_suite_cases (${COMMON}, suite_id TEXT DEFAULT '', testcase_id TEXT DEFAULT '')`,

  // ── APP 自动化（移动端）──
  // 设备：真机 / 模拟器，Appium 通过 udid 定位
  `CREATE TABLE IF NOT EXISTS app_devices (${COMMON}, name TEXT NOT NULL, udid TEXT DEFAULT '', platform TEXT DEFAULT 'Android', device_name TEXT DEFAULT '', os_version TEXT DEFAULT '', device_type TEXT DEFAULT 'emulator', screen_width INTEGER DEFAULT 0, screen_height INTEGER DEFAULT 0, appium_port INTEGER DEFAULT 4723, appium_server TEXT DEFAULT '', is_online INTEGER DEFAULT 0, last_seen TEXT DEFAULT '', remark TEXT DEFAULT '')`,
  // 应用：被测 APK/IPA
  `CREATE TABLE IF NOT EXISTS app_apps (${COMMON}, name TEXT NOT NULL, package_name TEXT NOT NULL, platform TEXT DEFAULT 'Android', version TEXT DEFAULT '', app_path TEXT DEFAULT '', activity_name TEXT DEFAULT '', is_active INTEGER DEFAULT 1, remark TEXT DEFAULT '')`,
  // 模块树：APP 用例的业务模块（支持多级）
  `CREATE TABLE IF NOT EXISTS app_modules (${COMMON}, app_id TEXT DEFAULT '', name TEXT NOT NULL, parent_id TEXT DEFAULT '', level INTEGER DEFAULT 1, sort_order INTEGER DEFAULT 0)`,
  // APP 用例
  `CREATE TABLE IF NOT EXISTS app_testcases (${COMMON}, module_id TEXT DEFAULT '', app_id TEXT DEFAULT '', name TEXT NOT NULL, description TEXT DEFAULT '', level TEXT DEFAULT 'P2', status TEXT DEFAULT 'draft', precondition TEXT DEFAULT '', expected_result TEXT DEFAULT '', tags TEXT DEFAULT '[]', file_ids TEXT DEFAULT '[]')`,
  // APP 用例步骤：action = click/input/swipe/back/wait/assert/launch_app/screenshot
  `CREATE TABLE IF NOT EXISTS app_case_steps (${COMMON}, testcase_id TEXT DEFAULT '', step_order INTEGER DEFAULT 0, action TEXT DEFAULT 'click', locator_strategy TEXT DEFAULT 'accessibility id', locator_value TEXT DEFAULT '', text TEXT DEFAULT '', timeout INTEGER DEFAULT 10, description TEXT DEFAULT '', expected_result TEXT DEFAULT '')`,
  // APP 执行记录
  `CREATE TABLE IF NOT EXISTS app_executions (${COMMON}, batch_id TEXT DEFAULT '', testcase_id TEXT DEFAULT '', device_id TEXT DEFAULT '', app_id TEXT DEFAULT '', executor TEXT DEFAULT '', status TEXT DEFAULT 'pending', trigger_type TEXT DEFAULT 'manual', step_results TEXT DEFAULT '[]', screenshots TEXT DEFAULT '[]', log TEXT DEFAULT '', error_message TEXT DEFAULT '', start_time TEXT DEFAULT '', end_time TEXT DEFAULT '', duration INTEGER DEFAULT 0)`,

  // ── P3-A 需求评审（六维评分 + 专项分析 + 问题清单）──
  // 需求文档：txt/md 粘贴或上传；状态流转 uploaded→processing→module_split→user_reviewing→ready_for_review→reviewing→review_completed/failed
  `CREATE TABLE IF NOT EXISTS requirement_documents (${COMMON}, title TEXT NOT NULL, description TEXT DEFAULT '', document_type TEXT DEFAULT 'md', content TEXT DEFAULT '', status TEXT DEFAULT 'uploaded', error_message TEXT DEFAULT '', version TEXT DEFAULT '1.0', word_count INTEGER DEFAULT 0, last_split_level TEXT DEFAULT 'h2')`,
  // 需求模块：AI 拆分或用户调整的功能模块
  `CREATE TABLE IF NOT EXISTS requirement_modules (${COMMON}, document_id TEXT DEFAULT '', title TEXT NOT NULL, content TEXT DEFAULT '', sort_order INTEGER DEFAULT 0, is_auto_generated INTEGER DEFAULT 1, confidence_score REAL DEFAULT 0)`,
  // 评审报告：六维评分（null 表示未产出）+ 问题统计 + 专项分析 JSON
  `CREATE TABLE IF NOT EXISTS review_reports (${COMMON}, document_id TEXT DEFAULT '', reviewer TEXT DEFAULT 'AI需求评审助手', review_type TEXT DEFAULT 'comprehensive', status TEXT DEFAULT 'pending', progress REAL DEFAULT 0, current_step TEXT DEFAULT '', error_message TEXT DEFAULT '', overall_rating TEXT DEFAULT '', completion_score INTEGER DEFAULT 0, clarity_score INTEGER DEFAULT 0, consistency_score INTEGER DEFAULT 0, completeness_score INTEGER DEFAULT 0, testability_score INTEGER DEFAULT 0, feasibility_score INTEGER DEFAULT 0, logic_score INTEGER DEFAULT 0, total_issues INTEGER DEFAULT 0, high_priority_issues INTEGER DEFAULT 0, medium_priority_issues INTEGER DEFAULT 0, low_priority_issues INTEGER DEFAULT 0, summary TEXT DEFAULT '', recommendations TEXT DEFAULT '', specialized_analyses TEXT DEFAULT '{}')`,
  // 评审问题：六类问题（specification/clarity/completeness/consistency/feasibility/logic）+ 优先级
  `CREATE TABLE IF NOT EXISTS review_issues (${COMMON}, report_id TEXT DEFAULT '', module_id TEXT DEFAULT '', issue_type TEXT DEFAULT 'clarity', priority TEXT DEFAULT 'medium', title TEXT NOT NULL, description TEXT DEFAULT '', suggestion TEXT DEFAULT '', location TEXT DEFAULT '', is_resolved INTEGER DEFAULT 0, resolution_note TEXT DEFAULT '')`,

  // ── P3-B 知识库 / RAG ──
  // 知识库：项目级，分块参数可覆盖全局默认
  `CREATE TABLE IF NOT EXISTS knowledge_bases (${COMMON}, name TEXT NOT NULL, description TEXT DEFAULT '', is_active INTEGER DEFAULT 1, chunk_size INTEGER DEFAULT 1000, chunk_overlap INTEGER DEFAULT 200)`,
  // 知识文档：粘贴文本或上传 txt/md；状态 pending/processing/completed/failed
  `CREATE TABLE IF NOT EXISTS knowledge_documents (${COMMON}, kb_id TEXT DEFAULT '', title TEXT NOT NULL, document_type TEXT DEFAULT 'txt', content TEXT DEFAULT '', url TEXT DEFAULT '', status TEXT DEFAULT 'pending', error_message TEXT DEFAULT '', file_size INTEGER DEFAULT 0, word_count INTEGER DEFAULT 0, chunk_count INTEGER DEFAULT 0)`,
  // 文档分块：BM25 检索直接扫描 content；vector_id 留给可选 embedding 升级
  `CREATE TABLE IF NOT EXISTS knowledge_chunks (${COMMON}, document_id TEXT DEFAULT '', kb_id TEXT DEFAULT '', chunk_index INTEGER DEFAULT 0, content TEXT DEFAULT '', start_index INTEGER DEFAULT 0, end_index INTEGER DEFAULT 0)`,
  // 查询日志：检索历史与耗时
  `CREATE TABLE IF NOT EXISTS knowledge_query_logs (${COMMON}, kb_id TEXT DEFAULT '', query TEXT NOT NULL, response TEXT DEFAULT '', retrieved_chunks TEXT DEFAULT '[]', retrieval_time REAL DEFAULT 0)`,

  // ── P3-C MCP 集成 ──
  // 远程 MCP 服务器配置：全局共享；HITL（人工审批）可按服务器/工具两级配置
  `CREATE TABLE IF NOT EXISTS mcp_configs (${COMMON}, name TEXT NOT NULL UNIQUE, url TEXT NOT NULL, transport TEXT DEFAULT 'streamable-http', headers TEXT DEFAULT '{}', is_active INTEGER DEFAULT 1, require_hitl INTEGER DEFAULT 0, hitl_tools TEXT DEFAULT '[]')`,
  // MCP 工具：同步自远程服务器的工具清单；require_hitl null 表示继承服务器级配置
  `CREATE TABLE IF NOT EXISTS mcp_tools (${COMMON}, config_id TEXT DEFAULT '', name TEXT NOT NULL, description TEXT DEFAULT '', input_schema TEXT DEFAULT '{}', require_hitl INTEGER DEFAULT -1, synced_at TEXT DEFAULT '')`,
  // MCP 调用审批队列：pending/approved/rejected，过期自动失效
  `CREATE TABLE IF NOT EXISTS mcp_hitl_requests (${COMMON}, config_id TEXT DEFAULT '', tool_name TEXT NOT NULL, arguments TEXT DEFAULT '{}', status TEXT DEFAULT 'pending', resolved_by TEXT DEFAULT '', resolved_at TEXT DEFAULT '', expires_at TEXT DEFAULT '')`,

  // ── P3-D Skill 沙箱 ──
  // Skill：ZIP 上传（安全解压）或内容直接粘贴；SKILL.md 元数据单独解析
  `CREATE TABLE IF NOT EXISTS skills (${COMMON}, name TEXT NOT NULL UNIQUE, description TEXT DEFAULT '', skill_content TEXT DEFAULT '', skill_path TEXT DEFAULT '', entry_script TEXT DEFAULT '', is_active INTEGER DEFAULT 1)`,
  // Skill 执行记录：命令、退出码、输出（脱敏后）
  `CREATE TABLE IF NOT EXISTS skill_executions (${COMMON}, skill_id TEXT DEFAULT '', command TEXT DEFAULT '', exit_code INTEGER DEFAULT -1, stdout TEXT DEFAULT '', stderr TEXT DEFAULT '', duration INTEGER DEFAULT 0, status TEXT DEFAULT 'pending', error_message TEXT DEFAULT '')`,
];

/** 对已存在的旧表补充新列（幂等；旧表不存在时跳过，便于独立建库测试） */
function patchColumn(db: DatabaseSync, table: string, col: string, ddl: string): void {
  const tableRow = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table) as { name: string } | undefined;
  if (!tableRow) return;
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${ddl}`);
}

export function createAutotestTables(db: DatabaseSync): void {
  for (const sql of STATEMENTS) db.exec(sql);

  // FIX-TC-REWORK：用例展示用数字序号与创建者（对齐上游 CE：ID 列可排序、创建者列）
  patchColumn(db, "testcases", "display_no", "INTEGER DEFAULT 0");
  patchColumn(db, "testcases", "creator", "TEXT DEFAULT 'admin'");
  patchColumn(db, "environments", "parent_id", "TEXT DEFAULT ''");
  patchColumn(db, "environments", "is_default", "INTEGER DEFAULT 0");
  patchColumn(db, "schedules", "schedule_type", "TEXT DEFAULT 'daily'");
  patchColumn(db, "schedules", "retry_enabled", "INTEGER DEFAULT 0");
  patchColumn(db, "schedules", "retry_count", "INTEGER DEFAULT 0");
  patchColumn(db, "schedules", "retry_interval", "INTEGER DEFAULT 0");
  patchColumn(db, "schedules", "auto_heal_enabled", "INTEGER DEFAULT 0");
  patchColumn(db, "schedules", "heal_case_limit", "INTEGER DEFAULT 0");
  patchColumn(db, "schedules", "actuator_id", "TEXT DEFAULT ''");
  // api_interfaces 完整度：对齐上游实现（setup/teardown hooks、variables、validators、extract、extract_meta）
  patchColumn(db, "api_interfaces", "setup_hooks", "TEXT DEFAULT '[]'");
  patchColumn(db, "api_interfaces", "teardown_hooks", "TEXT DEFAULT '[]'");
  patchColumn(db, "api_interfaces", "variables", "TEXT DEFAULT '{}'");
  patchColumn(db, "api_interfaces", "validators", "TEXT DEFAULT '[]'");
  patchColumn(db, "api_interfaces", "extract", "TEXT DEFAULT '{}'");
  patchColumn(db, "api_interfaces", "extract_meta", "TEXT DEFAULT '{}'");
  // testcases（功能用例）执行模式：hybrid 智能双模 / script_only 仅脚本 / ai_only 纯 AI 探索
  patchColumn(db, "testcases", "execution_mode", "TEXT DEFAULT ''");
  // skills 入口脚本路径（导入/解析后回写）
  patchColumn(db, "skills", "entry_script", "TEXT DEFAULT ''");
  // 知识文档分块数（老库幂等补列）
  patchColumn(db, "knowledge_documents", "chunk_count", "INTEGER DEFAULT 0");
  // FIX-A3：scheduled_tasks 补 environment_id 列（老库幂等迁移），定时执行时把环境传给套件执行
  patchColumn(db, "scheduled_tasks", "environment_id", "TEXT DEFAULT ''");
  // 跨场景任务模型：关联接口用例与性能场景（论文「测试计划支持跨场景编排」），老库幂等补列
  patchColumn(db, "scheduled_tasks", "api_case_ids", "TEXT DEFAULT '[]'");
  patchColumn(db, "scheduled_tasks", "performance_scenario_ids", "TEXT DEFAULT '[]'");
  // 任务中心新增性能/APP 独立模块：APP 用例 id 列表与执行设备 id，老库幂等补列
  patchColumn(db, "scheduled_tasks", "app_testcase_ids", "TEXT DEFAULT '[]'");
  patchColumn(db, "scheduled_tasks", "app_device_id", "TEXT DEFAULT ''");
}
