# 仿照 WHartTest 升级「UI 自动化 / 接口自动化」实施计划（v3 · 已确认）

> 状态：**已确认**（2026-12-04 决策：升级平台两个功能模块 + 本项目测试代码；知识库/RAG、MCP、Skill 沙箱、需求评审六维纳入范围；先接口后 UI；SQL 步骤后置待定）
> 基线 commit：WHartTest `master` 快照（`git_clone` history:false，1168 文件）
> 本地仓库：`D:\自动化管理`（branch `main`，工作区干净）
> 源码位置：`D:\WHartTest`

---

## 0. 精读结论（先看这个）

**两边结构高度同构**——本地项目本就是 WHartTest 的「React + Express 移植」，模型层几乎一一对应。真正差距集中在**执行链路**和**接口定义的完整度**，不是架构。

### 0.1 已验证的同构（不用重做）

| 能力 | WHartTest | 本地 | 判定 |
|------|-----------|------|------|
| UI 模块树（5 级） | `UiModule` | `ui_modules` | ✅ 已有 |
| UI 页面 | `UiPage` | `ui_pages` | ✅ 已有 |
| UI 元素 + 2 备用定位 + iframe 标志 | `UiElement` | `ui_elements`（backup1/2 + isIframe） | ✅ 已有 |
| 页面步骤 + 6 类型步骤明细 | `UiPageSteps/Detailed` | `ui_page_steps/_step_details` | ✅ 已有 |
| 用例 + 用例步骤（引用页面步骤） | `UiTestCase/CaseStepsDetailed` | `ui_testcases/_case_step_details` | ✅ 已有 |
| 公共数据 / 环境配置 / 登录态 | `UiPublicData/EnvironmentConfig/AuthState` | `ui_public_data/env_configs/auth_states` | ✅ 已有 |
| 执行记录 / 批次 / 执行机 | `UiExecutionRecord/Batch/Actuator` | `ui_executions/batch_executions/actuators` | ✅ 已有 |
| 场景用例 + 单接口用例 + 步骤快照 | `ApiTestCase/InterfaceCase` + Step | `api_testcases/api_interface_cases` + steps | ✅ 已有 |
| 任务套件 fail_fast / 报告明细 | `ApiTestTaskSuite/Case/Execution/Result` | `api_task_suites/case/execution/results` + `api_reports/details` | ✅ 已有 |

**结论：不需要新建表结构或新页面骨架，只需「补齐字段 + 接真实执行 + 补执行行为」。**

### 0.2 关键修正（v1 计划里的 3 条推断是错的）

1. **定位策略**：WHartTest 实际只有 9 种（`css/xpath/id/name/text/role/placeholder/label/test_id`），**没有 AltText / Title**。本地 `LocatorType` 也是这 9 种。→ **A1 差距不存在**。
2. **执行器**：`WHartTest_Actuator` 有**完整 Python 源码**（`executor.py` 2136 行 + `consumer.py` 1787 行），不是只有 56 MB exe。所有执行行为可读。
3. **本地执行链路**：`api/src/routes/autotest-ui.ts:131` 确实是 dry-run（`TODO(SP5+)`），但**真正的浏览器引擎已在仓库里**（`api/src/execution-engine.ts` + `case-execution.ts` + `browser.ts`），只是**没接到 AutoTest UI 模块**。→ 缺口是「接线」，不是「造引擎」。

### 0.3 真实差距（本次要做）

#### UI 自动化（后端执行链路为主）

| # | 能力 | WHartTest 行为（源码依据） | 本地现状 | 成本 |
|---|------|--------------------------|----------|------|
| U1 | **真实浏览器执行** | `executor.py::execute_test_case` 逐页面步骤执行 | `runUiCase` dry-run，全部 success/skipped | **L** |
| U2 | 9 定位策略翻译 | `_get_locator`：xpath/css/id/name/text/role/placeholder/label/test_id | `locator.ts` 已实现，但仅前端 | S |
| U3 | **备用定位降级** | 3 组定位依次尝试，主 5s / 备用 2s 超时（`_execute_step` L1469-1514） | 字段有，执行无 | M |
| U4 | **多层 iframe** | `>>>` / `>>` 分割，逐层 `frame_locator`（L1453-1466） | 字段有，执行无 | M |
| U5 | 操作类型全集 | goto/reload/go_back/go_forward/wait/wait_load/wait_network/switch_tab/screenshot + click/dblclick/right_click/fill/type/clear/check/uncheck/select/hover/focus/press/upload/captcha_recognize（L1431-1580） | 无执行 | **L** |
| U6 | **断言类型全集** | assert_visible/hidden/enabled/disabled/checked/text/value/contain_text/url/title/count | 无执行 | M |
| U7 | **SQL 步骤** | `_execute_sql_step`：pymysql + 权限校验（db_c_status / db_rud_status）+ 连接配置来自环境 | 无执行 | M |
| U8 | **Trace 录制 + 解析** | `browser_session_with_trace` + `trace_parser.py` | 有表字段 `trace_path/trace_data`，无录制 | M |
| U9 | **持久化上下文** | `persistent: true` + `user_data_dir` | 无 | S |
| U10 | **登录态注入** | `_apply_storage_state`：storageState + sessionStorage init script（L438-497） | `auth-state.ts` 有捕获，执行未接 | M |
| U11 | **stealth 反检测** | `--disable-blink-features=AutomationControlled`（L289-294） | 无 | S |
| U12 | 失败重试 / fail_fast / 步骤间隔 | `_execute_step_with_retry`（L1582） | `errorRetry` 字段有，执行无 | M |
| U13 | **执行画面帧流（WS 直播）** | `consumer.py::_start_exec_frame` + `frame_stream.py` | 无 | L（可后置） |
| U14 | **批量并发 + 精确停止单用例** | `execute_batch_concurrent` + `_stopped_cases` | 顺序 dry-run | M |
| U15 | **步骤录制会话** | `recorder_server.js` + `session_manager.py` + `views::UiRecorderSessionViewSet` | 有 `recorder.ts` + `src/pages/recorder/`，产物未对齐 | M |
| U16 | **登录态手动捕获** | `views::auth_capture` + `save_login_state` | `auth-auto-save.ts` 有 | M |
| U17 | **上传文件物化** | `_materialize_upload_files`：file_id → 下载缓存 → 上传 | 无 | M |
| U18 | **验证码识别** | `_execute_captcha_recognize` + OCR | 无 | L（可后置） |
| U19 | **AI 自愈** | `uiSelfHeal.ts`（失败自动生成修复步骤） | 任务中心有 `autoHealEnabled` 字段，执行未接 | L（可后置） |

> 优先集：**U1/U3/U4/U5/U6/U7/U10/U12**（核心执行链路）。U8/U13/U14 其次。U15-U19 后置。

#### 接口自动化（接口定义完整度 + 断言/提取 + 执行）

| # | 能力 | WHartTest 行为（源码依据） | 本地现状 | 成本 |
|---|------|--------------------------|----------|------|
| A1 | **接口定义字段** | `setup_hooks/teardown_hooks/variables/validators/extract/extract_meta` 独立列 | `api_interfaces` 表**无这些列**；前端 `InterfaceDetail.tsx` 的 extract/assert/hooks 标签页 `toDraft` 硬编码空 | **L** |
| A2 | **断言比较器全集** | 18 种：eq/ne/gt/ge/gte/lt/le/lte/contains/contained_by/type_match/regex_match/startswith/endswith/str_eq/length_equal/length_greater_than/length_less_than/length_greater_or_equals/length_less_or_equals（`validators.py`） | `assertion-utils.ts::compare` 仅 9 种 | M |
| A3 | **提取语义** | jmespath + `extract_meta.source`（response/request）（`runner.py` L487-494） | 点路径 `valueAtPath`，scope 仅 case/environment | M |
| A4 | **路径参数执行** | `apply_path_params_to_url`：`{param}` / `{ param }` / `:param` + `$var` 解析（`payloads.py` L171） | `runApiTest` 只处理 query params，**不处理 path_params** | M |
| A5 | **hook 执行** | `setup_hooks` / `teardown_hooks` 注入 `RunRequest`（`runner.py` L139-147） | 不执行 | M |
| A6 | **body 类型全集** | none/form-data/x-www-form-urlencoded/raw/binary + 文件上传（`payloads.py`，`runner_uploads.py`） | 仅 none/json/text/form | M |
| A7 | **自定义函数** | `load_custom_functions`：Python exec 注册到 Parser（`runner.py` L27-79） | 有 `api_functions` 表 + 页面，**执行未加载** | M |
| A8 | **SQL 接口执行** | `_create_sql_step`：fetchone/many/all/insert/update/delete（`runner.py` L151-194） | `api_interfaces` type=sql 有，`runApiTest` 只做 HTTP | M |
| A9 | 环境变量/全局头/verify | `run_testcase` 变量合并 + 全局头 + verify_ssl（L515-606） | `api_env_variables` 有继承解析；verify 无 | S |
| A10 | 报告明细完整度 | `ApiTestReportDetail`：request/response/validators/extracted_variables/attachment | `api_report_details` 表有，`getReport` 已回填 | S |
| A11 | 单接口用例执行 | `ApiInterfaceCase` precondition + 唯一 main（模型约束） | 有结构，执行未覆盖单接口用例（`runSuite` 只遍历步骤） | M |
| A12 | **约束快照** | `ApiInterfaceConstraint` 固化文档参数 | `buildConstraintSnapshot` 有，但未落库 | S |

> 优先集：**A1/A2/A3/A4/A5/A6/A7**（接口定义完整度 + 执行语义）。A8 需评估 MySQL 驱动。A10-A12 后置。

---

## 1. 范围与目标

### 1.1 本次目标

把本地平台的 **UI 自动化** 与 **接口自动化** 两个模块的执行行为对齐到 WHartTest 实测水位：
- UI：dry-run → 真实 Playwright 执行（多浏览器 / 备用定位降级 / 多层 iframe / 全操作与断言类型 / SQL 步骤 / 登录态注入 / 重试 / Trace）
- API：接口定义字段补全 + 18 种断言 + 提取语义 + 路径参数 / hook / body 类型 / 自定义函数执行

### 1.2 范围内 / 范围外

| 范围内 | 范围外（默认不做） |
|--------|--------------------|
| UI 执行链路（U1-U14 优先集） | 执行画面帧流 WS 直播（U13） |
| 接口定义完整度 + 执行语义（A1-A9 优先集） | 验证码 OCR（U18） |
| **知识库 / RAG（多格式解析、分块、向量化、混合检索、Reranker）** | AI 自愈可视化（U19） |
| **MCP 工具集成（远程服务管理、工具发现、HITL 审批）** | SQL 步骤（U7 / A8，**后置待定**——需评估引入 MySQL 驱动） |
| **Skill 沙箱系统（ZIP/Git 导入、三层纵深防御）** | |
| **需求评审六维评分（完整度/清晰度/一致性/可测性/可行性/逻辑性 + 8 种专项分析报告）** | |
| 单测 + 端到端冒烟回归（**同时升级本项目自己的测试代码**） | |

> 新纳入的 4 个模块规模：knowledge 45 文件、mcp_tools 34 文件、skills 78 文件、requirements 40 文件（后端 + 前端合计），排为 **Phase 3**。SQL 步骤因需引入 MySQL 驱动（本地无），**后置**到驱动方案确认后再做。

---

## 2. 阶段划分（基于真实差距重排）

### Phase 0 — 源码导读报告（已完成）
✅ 已产出本计划 §0 的差距矩阵。基线 `D:\WHartTest` 就位。

### Phase 1 — 接口自动化：数据模型 + 执行语义（先做，改动闭环小）

**耗时：2～3 天** · 文件：`api/src/data/autotest-tables.ts`、`api/src/routes/autotest-api.ts`、`autotest-cases.ts`、`autotest-tasks.ts`、`autotest-interface-run.ts`、`api/src/api-test-runner.ts`、`api/src/assertion-utils.ts`、`api/src/autotest/interface-detail.ts`、`src/types/autotest.ts`、`src/components/api/InterfaceDetail.tsx`、`src/pages/api-testing/InterfaceManage.tsx`

1. **表增量**：`api_interfaces` 加列 `setup_hooks/teardown_hooks/variables/validators/extract/extract_meta`（可空列，迁移脚本 `migrate-autotest.ts` 扩展，可回滚）。
2. **断言**：`assertion-utils.ts::compare` 补到 WHartTest 18 种比较器（新增 `gte/lte/type_match/regex_match/startswith/endswith/str_eq/length_*` 等），保持现有 9 种不破坏。
3. **提取**：`resolveExtractions` 支持 `extract_meta.source`（response/request）+ 数组下标路径（`data.list[0].id`，已有 `valueAtPath` 可扩展）。
4. **路径参数**：`runApiTest` 增加 `pathParams` 处理（`{param}` / `:param` 替换 + `$var` 解析），抽到 `payloads.ts` 纯函数（可单测）。
5. **hook**：`runApiTest` 增加 `setupHooks`/`teardownHooks`（用 `node:vm` 执行，受控沙箱，参照本地已有 `vm` 用法）。
6. **body 类型**：补 `form-data` / `binary`（复用 `x-www-form-urlencoded` 编码 + `File` 上传）。
7. **自定义函数**：`api_functions` 表在 `runApiTest` 前加载到 variables 作用域（`node:vm` 编译，注入 `$fn` 调用）。
8. **前端**：`InterfaceDetail.tsx` 的 `toDraft` 读真实字段（不再硬编码空），保存时写 `api_interfaces` 新列；`InterfaceManage.tsx` 表单同步。
9. **单测**：新增 `assertion-utils` 18 种比较器、`payloads` 路径参数、提取 source 的用例。

**验收**：`cd api && npm run build` 通过；`npx vitest run` 全绿；迁移可重复执行且可回滚；`node tests/smoke-autotest.mjs` 接口段落通过。

### Phase 2 — UI 自动化：真实执行链路（核心）

**耗时：3～5 天** · 文件：`api/src/routes/autotest-ui.ts`、`autotest-ui-runner.ts`、`api/src/execution-engine.ts`、`api/src/case-execution.ts`、`api/src/browser.ts`、`src/pages/ui-automation/*`、`src/api/services/autotest.ts`

1. **执行引擎桥接**：新增 `autotest-ui-executor.ts`，把 `ui_testcases → ui_page_steps → ui_page_step_details` 装配成步骤序列，驱动真实 Playwright（参照 `executor.py` 的 `_execute_step` 行为）。
2. **定位器**：主 + 2 备用降级（主 5s / 备用 2s），`locator.ts` 逻辑复用为后端共享纯函数。
3. **iframe**：`>>>` / `>>` 多层分割，逐层 `frame_locator`。
4. **操作类型**：page 级（goto/reload/go_back/go_forward/wait/wait_load/wait_network/switch_tab/screenshot）+ 元素级（click/dblclick/right_click/fill/type/clear/check/uncheck/select/hover/focus/press）+ upload。
5. **断言类型**：visible/hidden/enabled/disabled/checked/text/value/contain_text/url/title/count（用 Playwright `expect`）。
6. **SQL 步骤**：`pymysql` 等价物——本地用 Node，接入 `mysql2` 依赖（需评估；或用 `node:sqlite` 不支持 MySQL，需新增依赖）。权限校验 `db_c_status`/`db_rud_status` 照搬。
7. **登录态注入**：`auth-states.ts` 存储的 `stateJson` 注入 `storageState` + sessionStorage init script。
8. **重试 / fail_fast / 步骤间隔**：`_execute_step_with_retry` 语义移植（`errorRetry` 字段）。
9. **Trace**：`browser_session_with_trace` 录制 zip + 解析时间线写 `trace_data`。
10. **批量执行**：真实并行（`Promise.all` + 并发槽位 = 执行机 maxSlots），停止单用例。
11. **执行机调度**：`pickActuator` 已实现，接真实执行时校验槽位 + 心跳。
12. **前端**：执行记录页显示真实步骤结果（status/message/screenshot），Trace 详情对齐。

**验收**：对本地平台自身页面（登录 → 新建 → 断言）跑一条真实用例端到端通过；批量 2 用例并发；`node tests/smoke-autotest.mjs` 扩展 UI 段落通过。

### Phase 3 — 新增模块：知识库/RAG、MCP、Skill 沙箱、需求评审六维

**耗时：8～15 天（可分 4 个子阶段）** · 参照 `D:\WHartTest\WHartTest_Django\{knowledge,mcp_tools,skills,skill_runner,requirements,orchestrator_integration,langgraph_integration}` + `WHartTest_Vue\src\features\{knowledge,skills,requirements,langgraph}` + `WHartTest_MCP` + `WHartTest_Skills`

1. **知识库 / RAG**：文档上传（PDF/Word/Excel/PPT/Markdown/链接）→ 解析 → 分块 → 向量化（本地嵌入式向量存储）→ Dense+BM25 混合检索 + RRF 融合 + Reranker 精排。
2. **MCP 工具集成**：远程服务管理（streamable-http/SSE）、工具发现与同步、HITL 人工审批、内置 MCP 工具（项目/模块/用例 CRUD）。
3. **Skill 沙箱系统**：ZIP/Git 导入、SKILL.md 规范、三层纵深防御（执行链沙箱）。
4. **需求评审六维**：完整度/清晰度/一致性/可测性/可行性/逻辑性六维评分、状态流转、8 种专项分析报告。
5. 以上均接入本地 React + Express 技术栈，参照 WHartTest 的行为契约重写。
6. 同步升级本项目测试代码（`src/__tests__/`、`api/src/__tests__/`、`tests/`）。

**验收**：各子阶段独立跑通；`npm run test:run` + `cd api && npm run test:run` 全绿。

### Phase 4 — 回归、文档与提交

**耗时：0.5～1 天**

1. 根目录 `npm run test:run` + `cd api && npm run test:run` 全绿。
2. `npm run check` + `npm run lint` + `cd api && npm run lint`。
3. 更新 `README.md`（API 路由总览表、数据库表说明、AutoTest 改造章节、版本记录）。
4. `git_scan` 确认 → `git_commit_push`（审计门禁通过后 commit + push；推送前需你确认）。

---

## 3. 里程碑与产出物

| 里程碑 | 产出物 | 预估 |
|--------|--------|------|
| M0 | ✅ `D:\WHartTest` + 源码导读报告（本计划 §0） | 已完成 |
| M1 | 接口自动化完整度（表/断言/提取/路径参数/hook/body/自定义函数）+ 单测 | 2–3 天 |
| M2 | UI 自动化真实执行链路 + 冒烟扩展 | 3–5 天 |
| M3 | 知识库/RAG + MCP + Skill 沙箱 + 需求评审六维 | 8–15 天 |
| M4 | 全量回归 + README + 提交推送 | 0.5–1 天 |
| **合计** | | **约 14–25 人日** |

---

## 4. 风险与对策

| 风险 | 影响 | 对策 |
|------|------|------|
| SQL 步骤（引入 mysql2） | M2.6（**已实现后移除**） | 曾引入 mysql2@3 接入 UI stepType=2 + 接口 type=sql，2026-12-04 决定移除：平台元数据用 SQLite，不依赖外部 MySQL，避免引入未实测的 MySQL 客户端代码 |
| `node:vm` 执行自定义函数/hook 的安全 | 代码执行风险 | 严格沙箱 + 禁 `require`/`process` 关键 API + 超时；参照本地已有 vm 用法；审计门禁提示 |
| 改 `api_interfaces` 表 | 既有数据 | 只加可空列；迁移前备份 `api/data/app.db`；保留 rollback |
| 本地执行引擎（execution-engine.ts）与 AutoTest 步骤模型不匹配 | M2 接线复杂 | 先用 `executor.py` 行为做参考，抽象出「步骤 → Playwright 动作」纯映射，避免耦合现有引擎 |
| 执行器参考代码是 Python | 行为移植偏差 | 以 `executor.py` 注释的时序/超时/降级语义为准，逐条对照 |
| 范围蔓延 | 工期失控 | 严格限定 §1.2；U13/U18/U19 单列 backlog |
| 参考仓库后续更新 | 基线漂移 | 锁定当前快照为基线，报告标注 |

---

## 5. 决策（已确认）

| # | 问题 | 决策 |
|---|------|------|
| 1 | 读法 A / B | **A + B**：升级平台两个功能模块，同时升级本项目自己的测试代码 |
| 2 | 范围（知识库/RAG、MCP、Skill、六维） | **纳入**，排为 Phase 3 |
| 3 | 优先级 | **先接口（M1）后 UI（M2）** |
| 4 | SQL 步骤（引入 mysql2） | **已实现后移除**（2026-12-04）：曾接入 UI stepType=2 + 接口 type=sql，因平台元数据用 SQLite、无需外部 MySQL，决定移除以保持工程干净 |
| 5 | 推送 | 完成后先本地提交 + 审计，**推送前再确认** |

---

## 6. 下一步（已确认，立即执行）

```
Phase 1 开始 → 表增量 + 迁移 + 断言/提取/路径参数/hook/body/自定义函数 + 单测
→ 验收（build + vitest + 冒烟）→ Phase 2 UI 执行链路 → Phase 3 四大模块 → Phase 4 回归 + 提交
```
