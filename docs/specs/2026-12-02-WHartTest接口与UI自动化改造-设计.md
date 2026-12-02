# WHartTest 接口自动化与 UI 自动化改造 — 设计说明

- 日期：2026-12-02
- 状态：设计完成，待用户审阅后进入实施规划
- 工作区：`D:\自动化管理`

## 1. 背景与现状

### 1.1 当前系统
本地项目是一个自动化测试管理平台（README 中称 AutoTest，package.json 名为 `trae-project`），技术栈：

- 前端：React 18 + TypeScript + Vite 6 + Tailwind CSS + Zustand + Recharts
- 后端：Node.js 22 + Express 4 + SQLite（`node:sqlite`），15 张表、14 个路由模块
- 浏览器自动化：Playwright 1.52

现有与本次改造相关的模块：

| 能力 | 前端 | 后端 | 数据 |
|---|---|---|---|
| 接口测试 | `src/pages/ApiTesting.tsx`（接口分组、断言、变量提取、环境、Postman 导入、集合执行、Allure 报告） | `api/src/routes/api-tests.ts`、`api-test-runner.ts`、`api-collection-runner.ts` | `api_cases`、`api_executions`、`api_collection_runs` |
| UI 自动化 | `src/pages/Cases.tsx`、`CaseEditor.tsx`、`Recorder.tsx`、`ElementLibrary.tsx`、`Execution.tsx` | `api/src/routes/cases.ts`、`recorder.ts`、`case-execution.ts`、`elements.ts` | `cases`、`executions`、`elements`、`reports` |
| 公共 | `Environments.tsx`、`Schedules.tsx`、`Reports.tsx`、`Settings.tsx` | 对应路由 | `environments`、`schedules`、`settings` 等 |
| 登录态 | 录制页自动保存 | `api/src/auth-state.ts`、`routes/auth-states.ts` | 文件 `api/data/auth-states/<hostname>.json`（Playwright storageState，**非数据库表**） |

关键事实：后端真实存在（`api/src/index.ts` 挂载 `/api/cases`、`/api/api-tests` 等路由；`api/src/data/db.ts` 幂等建表）。**本改造扩展现有后端与前端，不引入 mock 服务层。**

### 1.2 参照目标 WHartTest
WHartTest（[MGdaasLab/WHartTest](https://github.com/MGdaasLab/WHartTest)）是 Django 5.2 + DRF + Vue 3 的 AI 驱动测试平台。本次参照其两个核心自动化模块的数据模型、页面结构与关键行为：

- 接口自动化：接口模块树、接口定义注册表、环境继承、类型化变量、全局 Header、数据库配置、自定义函数、标签、场景用例 + 单接口用例、步骤快照 `interface_data`、同步配置、任务套件与两级报告。
- UI 自动化：5 级模块树、页面对象、元素定位（9 种策略 + 2 组备用）、页面步骤（6 种类型）、用例复用页面步骤、公共数据、环境配置、登录态 storageState、执行机能力注册表、执行记录含截图/视频/Trace/日志。
- AI：LLM 配置、提示词、流式对话、接口用例生成后强制试跑修复（≤5 次）、UI 一键生成。

### 1.3 调研结论要点
- WHartTest 全部实体按 **Project** 隔离，大量 `unique_together(name, project)` 与跨项目校验。
- `ApiModule` / `UiModule` 均为 5 级自关联树，`level = parent.level + 1`。
- 接口用例分两类：`ApiTestCase`（场景，`steps[]`）与 `ApiInterfaceCase`（单接口，`role=precondition|main`，main 唯一）。
- 步骤的核心 schema 是 JSON：`interface_data`（method/url/headers/params/body/extract/variables/validators/setup_hooks/teardown_hooks/file_ids）、`config`、`sync_trigger`；UI 侧为 `flow_data`、`case_data`、`trace_data`、`environment` 快照。
- 执行机不是数据库实体：WebSocket 注册的能力字典 + Redis slot 租约；DB 只保存 `actuator_id` 与执行快照。
- 单接口用例生成/修复的硬约束：生成后强制试跑，修复上限 5 次，不允许删除已保存用例，写操作后清理数据。

## 2. 目标、范围与非目标

### 2.1 目标
把当前平台的「接口测试」与「UI 自动化测试」两个模块，按 WHartTest 的功能模型重构：**数据模型对齐、页面结构对齐、关键行为对齐**，并新增 AI 生成/修复能力与旧数据迁移。

### 2.2 范围（用户已确认，四项全选）
1. 前端页面与术语对齐
2. 后端数据模型与 API 重构
3. AI 生成/修复能力
4. 历史数据迁移

### 2.3 非目标（本次不做，避免失控）
- 不引入 Django / Vue 技术栈，不替换现有技术栈。
- 不做 WHartTest 的需求评审、RAG 知识库算法实现（仅保留菜单入口，后续迭代）。
- 不做完整 LangGraph 编排、MCP 工具服务、Skills 商店、HITL 审批流；AI 范围收敛为「OpenAI 兼容 API + 生成/修复 + 简单对话页」。
- 不做 Redis slot 租约与真实 WebSocket 执行机集群；执行机先落能力表 + 本地 Playwright 注册，保留 `busy_slots/max_slots` 语义。

## 3. 方案选择

| 方案 | 做法 | 优点 | 缺点 |
|---|---|---|---|
| A 高保真 1:1 重构 | 逐表映射 WHartTest Django 模型，新增约 20 张表 | 未来可无缝对接 WHartTest 生态 | 工程量最大，两端重写，AI 需引入 LangGraph/MCP |
| **B 核心对齐 + 幂等扩展（已选）** | 保留现有表与功能，新增 WHartTest 核心实体与页签结构；AI 用 OpenAI 兼容 API | 风险可控、旧数据不丢、可分阶段验收 | 非 100% 功能对等 |
| C 仅前端换皮 | 只改菜单/术语，数据塞进现有 JSON 字段 | 最快 | 数据模型未对齐，后续对接困难 |

选择 B 的依据：用户要求前后端 + AI + 迁移全做，但现有系统已有可用的后端与数据，保留并扩展可最大化复用既有能力（Postman 导入、Allure 报告、录制器、Playwright 执行引擎）。

## 4. 架构设计

### 4.1 总体架构
- 技术栈不变：React 18 + Vite 6 + TS + Tailwind + Zustand；Node 22 + Express 4 + node:sqlite；Playwright。
- 新增 **Project 作用域**：所有新实体带 `project_id`，默认项目兜底；前端顶部加项目选择器，切换项目后所有列表重新加载。
- 后端沿用幂等建表模式：`CREATE TABLE IF NOT EXISTS` + `PRAGMA table_info` 补列，迁移脚本可重复执行。
- 新增路由挂到 `api/src/index.ts`：`/api/projects`、`/api/wharttest/api/*`、`/api/wharttest/ui/*`、`/api/ai/*`；旧路由保留兼容。

### 4.2 后端分层
- `api/src/data/db.ts`：新增所有表的幂等建表与补列逻辑。
- `api/src/routes/wharttest-api.ts`：接口自动化 CRUD + 执行 + 报告 + 任务。
- `api/src/routes/wharttest-ui.ts`：UI 自动化 CRUD + 执行 + 执行机。
- `api/src/routes/ai.ts`：LLM 配置、提示词、会话、生成/修复入口。
- `api/src/ai/llm-client.ts`：OpenAI 兼容 HTTP 客户端（流式 + 非流式）。
- `api/src/migrate-wharttest.ts`：旧数据迁移脚本，可重复执行、可回滚（记录迁移批次）。

### 4.3 前端分层
- `src/types/index.ts`：新增 Project / ApiModule / ApiInterface / ApiTestCaseStep / UiModule / UiPage / UiPageSteps / UiAuthState / Actuator 等类型。
- `src/api/endpoints.ts`：新增 WHartTest 风格端点常量。
- `src/api/services/wharttest.ts`、`src/api/services/ai.ts`：服务层。
- `src/pages/api-testing/`：接口自动化页签（基于 `ApiTesting.tsx` 拆分重组）。
- `src/pages/ui-automation/`：UI 自动化页签 + 模块树 + Trace 详情。
- `src/pages/ai/`：LLM 配置、对话、提示词页面。
- `src/components/ProjectSelector.tsx`、`ModuleTree.tsx`：共享组件。

## 5. 数据模型设计

> 命名保持 WHartTest 语义，SQLite 用 snake_case；JSON 字段存 TEXT，读取时解析。所有新表带 `project_id TEXT DEFAULT ''`（默认项目）；为支持迁移回溯与回滚，所有新表另带 `source_id TEXT DEFAULT ''`、`source_table TEXT DEFAULT ''`（记录旧数据来源）。

### 5.1 共享层

| 表 | 关键字段 |
|---|---|
| `projects` | `id`, `name UNIQUE`, `description`, `created_at`, `updated_at` |
| `environments`（扩展） | 新增 `parent_id`（继承链）、`is_default`；`variables` 保持 JSON，类型化变量另存 `api_env_variables` |
| `api_env_variables` | `id`, `environment_id`, `name`, `value`, `type` (string/integer/float/boolean/json/list/dict), `description`, `is_sensitive` |
| `api_global_headers` | `id`, `project_id`, `name`, `value`, `description`, `is_enabled` |
| `api_db_configs` | `id`, `project_id`, `name`, `db_type` (mysql/postgresql/oracle), `host`, `port`, `username`, `password`, `database`, `charset`, `is_active`, `connection_params` JSON |
| `api_functions` | `id`, `project_id`, `name`, `code`, `description`, `is_active` |
| `api_tags` / `api_case_groups` | 标签（name/color）与用例分组树（self-parent） |

环境继承：`get_all_variables()` 沿 `parent_id` 链合并，子覆盖父；DB 配置同样沿链查找；禁止环与跨项目引用。

### 5.2 接口自动化

| 表 | 关键字段 |
|---|---|
| `api_modules` | `id`, `project_id`, `name`, `parent_id`, `level`, `sort_order`, `description`；5 级树 |
| `api_interfaces` | `id`, `project_id`, `module_id`, `name`, `type` (http/sql), `method`, `url`, `headers`/`params`/`path_params`/`body` JSON, `sql_method`/`sql`/`sql_params`/`sql_size`, `status`, `constraints` JSON, `file_ids` JSON |
| `api_testcases` | `id`, `project_id`, `group_id`, `name`, `description`, `priority` (P0-P3), `config` JSON, `tags` JSON, `file_ids` JSON |
| `api_testcase_steps` | `id`, `testcase_id`, `step_order`, `name`, `interface_data` JSON, `config` JSON, `origin_interface_id`, `sync_fields` JSON, `last_sync_time` |
| `api_interface_cases` | `id`, `project_id`, `interface_id`, `name`, `priority`, `config` JSON |
| `api_interface_case_steps` | `id`, `case_id`, `role` (precondition/main，main 唯一), `step_order`, `interface_data` JSON, `config` JSON, `origin_interface_id`, `sync_fields` JSON |
| `api_sync_configs` / `api_sync_history` | 接口→用例→步骤的同步字段、模式、触发；同步前后数据审计 |
| `api_task_suites` | `id`, `project_id`, `name`, `description`, `fail_fast`, `priority` |
| `api_task_suite_cases` | `id`, `suite_id`, `case_type` (scenario/interface), `testcase_id` 或 `interface_case_id`, `step_order` |
| `api_task_executions` | `id`, `suite_id`, `status`, `environment_id`, `start_time`, `end_time`, `total_count`, `success_count`, `fail_count`, `error_count` |
| `api_task_case_results` | `id`, `execution_id`, `case_type`, `case_id`, `status`, `start_time`, `end_time`, `error_message`, `report_id` |
| `api_reports` / `api_report_details` | 报告头（status/counts/duration/summary JSON）；明细（step/request/response/validators/extracted_variables/attachment） |

**`interface_data` JSON 契约**（步骤核心）：
```json
{
  "method": "POST", "url": "...", "headers": [], "params": [], "body": {},
  "extract": [], "variables": {},
  "validators": [{"eq": ["status_code", 200]}],
  "setup_hooks": [], "teardown_hooks": [], "file_ids": []
}
```
步骤保存的是**快照**，接口定义变更后不自动覆盖已有步骤；同步通过 `sync_fields` + `sync_configs` 显式触发。

### 5.3 UI 自动化

| 表 | 关键字段 |
|---|---|
| `ui_modules` | `id`, `project_id`, `name`, `parent_id`, `level`, `sort_order`；5 级树 |
| `ui_pages` | `id`, `project_id`, `module_id`, `name`, `url`, `description` |
| `ui_elements` | `id`, `page_id`, `name`, `locator_type` (css/xpath/text/role/label/placeholder/test_id/id/name), `locator_value`, `locator_index`, `backup_1_type/value/index`, `backup_2_type/value/index`, `wait_time`, `is_iframe`, `iframe_locator`, `description` |
| `ui_page_steps` | `id`, `project_id`, `page_id`, `module_id`, `name`, `description`, `run_flow`, `flow_data` JSON, `auth_state_id`, `file_ids` JSON |
| `ui_page_step_details` | `id`, `page_step_id`, `step_type` (0 元素操作/1 断言/2 SQL/3 自定义变量/4 条件判断/5 Python), `element_id`, `step_sort`, `ope_key`, `ope_value` JSON, `sql_execute`, `custom`, `condition_value`, `func`, `description` |
| `ui_testcases` | `id`, `project_id`, `module_id`, `env_config_id`, `name`, `description`, `level` (P0-P3), `status`, `front_custom`/`front_sql`/`posterior_sql`/`parametrize` JSON, `case_flow`, `file_ids` |
| `ui_case_step_details` | `id`, `test_case_id`, `page_step_id`, `case_sort`, `case_data` JSON, `case_cache_data`, `case_cache_ass`, `switch_step_open_url`, `error_retry`, `status`, `error_message`, `result_data` |
| `ui_public_data` | `id`, `project_id`, `type` (0 字符串/1 整数/2 列表/3 字典), `key`, `value`, `is_enabled` |
| `ui_env_configs` | `id`, `project_id`, `name`, `base_url`, `is_default`（每项目唯一）, `db_c_status`, `db_rud_status`, `db_type`, `mysql_config` JSON, `extra_config` JSON |
| `ui_auth_states` | `id`, `env_config_id`, `name`, `state_json`（cookies + localStorage + sessionStorage）, `is_active`, `description` |
| `ui_actuators` | `id`, `name`, `supported_browsers` JSON, `default_browser`, `supports_headed`, `supports_headless`, `max_slots`, `busy_slots`, `is_open`, `version`, `labels` JSON, `os`, `last_heartbeat` |
| `ui_batch_executions` | `id`, `project_id`, `name`, `total_cases`, `passed_cases`, `failed_cases`, `status`, `trigger_type`, `actuator_id`, `start_time`, `end_time`, `duration` |
| `ui_executions` | `id`, `batch_id`, `test_case_id`, `executor`, `status`, `trigger_type`, `environment` JSON（脱敏）, `step_results` JSON, `screenshots` JSON, `video_path`, `trace_path`, `trace_data` JSON, `log`, `error_message`, `start_time`, `end_time`, `duration` |
| `schedules`（扩展） | 新增 `target_type` (ui_automation/test_suite), `schedule_type` (once/hourly/daily/weekly), `retry_enabled`, `retry_count`, `retry_interval`, `auto_heal_enabled`, `heal_case_limit`, `actuator_id` |

执行机语义：`busy_slots` 由本地注册心跳维护（不引入 Redis），`available = max_slots - busy_slots`；执行时按 `supported_browsers` / `headless` / `labels` 匹配。执行快照中的密码/token 字段写库前脱敏。

### 5.4 AI 层

| 表 | 关键字段 |
|---|---|
| `ai_llm_configs` | `id`, `name`, `provider` (openai_compatible/deepseek/qwen/ollama), `api_url`, `api_key`, `model`, `system_prompt`, `supports_vision`, `context_limit`, `request_timeout`, `max_retries`, `enable_streaming`, `is_active` |
| `ai_prompts` | `id`, `name`, `type` (general/test_case_execution/analysis...), `content`, `is_active` |
| `ai_chat_sessions` | `id`, `project_id`, `title`, `module_key`, `token_used`, `created_at` |
| `ai_chat_messages` | `id`, `session_id`, `role` (human/ai/tool/system), `content`, `metadata` JSON, `created_at` |

生成流程约束（接口用例）：生成并保存后 → 列出环境并让用户确认 → 执行试跑 → 失败则分析并修复，**最多 5 次** → 不删除已保存用例 → 写操作后清理产生的数据 → 汇总。UI 一键生成：收集功能用例 + 环境 + 已有页面/元素查重 → 流式生成 → 落入 `ui_page_steps` / `ui_testcases`。

## 6. API 契约（新增端点）

```
GET    /api/projects
POST   /api/projects
GET    /api/wharttest/api/modules | POST ... | PUT/DELETE /:id
GET    /api/wharttest/api/interfaces | POST ... | PUT/DELETE /:id
GET    /api/wharttest/api/global-headers | POST ... | PUT/DELETE /:id
GET    /api/wharttest/api/env-variables | POST ... | PUT/DELETE /:id
GET    /api/wharttest/api/db-configs | POST ... | PUT/DELETE /:id
GET    /api/wharttest/api/functions | POST ... | PUT/DELETE /:id
GET    /api/wharttest/api/tags | /case-groups | POST ... | PUT/DELETE /:id
GET    /api/wharttest/api/testcases | POST ... | PUT/DELETE /:id
GET    /api/wharttest/api/interface-cases | POST ... | PUT/DELETE /:id
GET    /api/wharttest/api/sync-configs | POST /sync
GET    /api/wharttest/api/task-suites | POST ... | POST /:id/run
GET    /api/wharttest/api/reports | GET /:id
GET    /api/wharttest/ui/modules | POST ... | PUT/DELETE /:id
GET    /api/wharttest/ui/pages | ui/elements | ui/page-steps | ui/testcases
POST   /api/wharttest/ui/testcases/:id/run | POST /batch-run
GET    /api/wharttest/ui/executions | /:id | /trace/:id
GET    /api/wharttest/ui/actuators | POST /register | POST /:id/heartbeat
GET    /api/wharttest/ui/public-data | ui/env-configs | ui/auth-states
GET    /api/ai/configs | POST | PUT/DELETE /:id
GET    /api/ai/prompts | POST | PUT/DELETE /:id
POST   /api/ai/chat | POST /api/ai/generate/api-case | /generate/ui-case
```
统一响应沿用 `src/api/client.ts` 的 `{ ok, data, error, status }`。

## 7. 前端页面结构

### 7.1 菜单与路由
侧栏改为 WHartTest 风格分组：首页 / **接口自动化** / **UI自动化** / 任务中心 / 执行中心 / 报告中心 / 环境管理 / 定时调度 / AI对话 / 系统设置（保留现有「性能测试」「录制功能」「告警通知」入口不删）。

路由：
- `/api-testing/*`：接口管理、接口用例、场景用例、测试任务、测试报告、环境管理、自定义函数、同步配置（8 页签）
- `/ui-automation/*`：左侧模块树 + 页面管理、页面步骤、测试用例、执行记录、批量执行、公共数据、环境配置、执行器（8 页签）
- `/ui-automation/trace/:id`：Trace 详情
- `/task-center`、`/ai/chat`、`/ai/configs`、`/ai/prompts`

### 7.2 关键交互
- 顶部项目选择器，切换后所有列表按 `project_id` 重新加载。
- 接口页：接口定义 CRUD（http/sql）、状态、约束快照展示；环境继承解析预览；全局 Header 注入预览。
- 接口用例页：两类用例编辑；步骤快照 `interface_data` 编辑（断言/提取/前后置脚本）；单接口用例保证唯一 main 步骤；同步按钮按 `sync_fields` 更新。
- 接口任务页：套件构建器（选用例、排序、`fail_fast`、绑定环境）→ 执行 → 报告列表 → 报告详情（步骤级 request/response/断言/提取变量）。
- UI 页：5 级模块树；元素 9 种定位 + 2 组备用配置；页面步骤 6 类型编辑器；用例引用页面步骤并用 `case_data` 覆盖；执行记录含截图/视频/Trace/日志，Trace 详情可视化。
- AI 页：LLM 配置；对话（流式、token 统计）；接口生成后强制试跑修复（≤5 次）；UI 一键生成。

## 8. 迁移方案

- 旧表全部保留，新增迁移脚本 `api/src/migrate-wharttest.ts`，记录迁移批次，可重复执行。
- 映射：
  - `api_cases` → `api_interfaces`（接口定义）+ `api_testcases`（场景用例）+ `api_testcase_steps`（一条步骤快照，字段来自旧用例的 method/url/headers/query_params/body/assertions/extractions/variables）。
  - `api_executions` / `api_collection_runs` → `api_reports` / `api_report_details` / `api_task_executions`。
  - `cases` + `steps_json` → `ui_testcases` + `ui_page_steps` + `ui_case_step_details`（按 action 映射步骤类型）。
  - `elements` → `ui_elements`（旧 `selector_type` 映射到 css/xpath/text/role）。
  - `environments` → `api_env_variables` / `ui_env_configs`；文件 `api/data/auth-states/<hostname>.json`（登录态，非 DB 表）→ `ui_auth_states.state_json`，按 host 读取并写入新表，原文件保留不删。
- 每条新记录回填 `source_id` 与 `source_table`，便于回溯与回滚。
- 迁移后旧页面仍可用（兼容入口），新页面读新表。

## 9. 实施顺序与验收

### 9.1 顺序
1. SP0 设计文档（本文件，已完成）
2. SP1 共享底座：Project、模块树组件、路由/菜单、类型与端点
3. SP2 接口自动化：接口定义/环境体系 → 两类用例与步骤快照 → 任务/执行/报告
4. SP3 UI 自动化：模块/页面/元素 → 页面步骤/用例 → 公共数据/环境/登录态/执行机 → 执行/Trace/批量/定时
5. SP4 AI：配置/提示词/对话 → 接口生成试跑修复 → UI 一键生成
6. SP5 迁移与回归：迁移脚本、端到端冒烟、单测与构建

### 9.2 验收标准
- 数据模型：新表字段与 WHartTest 对齐（`interface_data`、`setup_hooks`、`validators`、`extract`、`role=precondition|main`、`case_sort`、`trace_data`、`auto_heal_enabled` 等）。
- 行为：环境继承、步骤快照独立、main 唯一、试跑修复 ≤5 次、执行机 slot 计算、写后清理、敏感信息脱敏。
- 工程：`npm run check` / `npm run build` / `npm run test:run` 全绿；新增单测覆盖环境继承、步骤快照、slot 计算。
- 迁移：旧数据可完整迁移，重复执行不产生重复记录，可回滚。

## 10. 风险与规避

| 风险 | 影响 | 规避 |
|---|---|---|
| 现有 `ApiTesting.tsx` 为扁平用例，重构冲击大 | 返工 | 旧页保留兼容入口，新页并行开发，SP2 末切换 |
| 执行机依赖真实 Playwright/WebSocket | UI 执行无法真实验证 | 先落能力表 + 本地注册 + mock 结果，真实联调后置 |
| AI 依赖密钥与网络 | AI 线不可验 | LLM 配置支持自定义 `api_url`，可用本地兼容模型 |
| 迁移破坏旧数据 | 数据丢失 | 事务 + 批次记录 + 可回滚；迁移前备份 `app.db` |
| 范围过大 | 延期 | 严格按 SP1→SP5 顺序，每阶段验收后再进入下一阶段 |

## 11. 参考来源

- [WHartTest README](https://raw.githubusercontent.com/MGdaasLab/WHartTest/master/README.md)
- [api_interfaces/models.py](https://raw.githubusercontent.com/MGdaasLab/WHartTest/master/WHartTest_Django/api_interfaces/models.py)
- [api_testcases/models.py](https://raw.githubusercontent.com/MGdaasLab/WHartTest/master/WHartTest_Django/api_testcases/models.py)
- [api_testtasks/models.py](https://raw.githubusercontent.com/MGdaasLab/WHartTest/master/WHartTest_Django/api_testtasks/models.py)
- [ui_automation/models.py](https://raw.githubusercontent.com/MGdaasLab/WHartTest/master/WHartTest_Django/ui_automation/models.py)
- [langgraph_integration/models.py](https://raw.githubusercontent.com/MGdaasLab/WHartTest/master/WHartTest_Django/langgraph_integration/models.py)
- [WHartTest_Vue/src/router/index.ts](https://raw.githubusercontent.com/MGdaasLab/WHartTest/master/WHartTest_Vue/src/router/index.ts)
