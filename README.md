# AutoTest — 自动化测试管理平台

基于 Playwright 的全栈自动化测试管理平台，覆盖 **UI 自动化测试**、**API 测试**、**性能测试** 三大场景，支持定时调度、告警通知、测试计划编排。

## 技术栈

| 层 | 技术 |
|----|------|
| 前端 | React 18 + TypeScript + Vite 6 + Tailwind CSS + Zustand + Recharts |
| 后端 | Node.js 22 + Express 4 + SQLite（node:sqlite 内置） |
| 浏览器自动化 | Playwright 1.52（支持 headless/headed） |
| 定时调度 | node-cron 4.6 |

## 快速开始

### 环境要求

- Node.js 22+
- npm 10+

### 安装

```bash
# 安装前端依赖
npm install

# 安装后端依赖
cd api
npm install
cd ..
```

### 启动

Windows 下直接双击 `启动.bat`，或手动：

```bash
# 终端 1：启动后端 API（监听 3001）
cd api
npm run dev

# 终端 2：启动前端（监听 5173）
npm run dev
```

- 前端 UI：<http://localhost:5173>
- API 文档：<http://localhost:3001/api/docs>
- OpenAPI 规范：<http://localhost:3001/api/docs/openapi.json>

> 平台无需登录认证，所有接口开放访问（本地/内网使用场景）。

## API 路由总览

| 模块 | 前缀 | 说明 |
|------|------|------|
| UI 用例 | `/api/cases/*` | 测试用例 CRUD、执行、取消 |
| 执行记录 | `/api/executions/*` | 执行结果、日志、截图、Allure 导出 |
| 报告 | `/api/reports/*` | 测试报告 |
| 元素库 | `/api/elements/*` | UI 元素选择器管理 |
| 环境 | `/api/environments/*` | 测试环境配置 |
| 定时调度 | `/api/schedules/*` | Cron 定时任务 |
| 告警 | `/api/alerts/*` | 通知规则 |
| 统计 | `/api/stats` | 统计看板 |
| 设置 | `/api/settings/*` | 系统设置 |
| 录制 | `/api/recorder/*` | 录制器（浏览器操作） |
| 模块 | `/api/modules/*` | 目录树管理 |
| 自动检测 | `/api/auto-detect/*` | 浏览器元素检测 |
| API 测试 | `/api/api-tests/*` | API 用例、集合、执行 |
| 性能测试 | `/api/performance-tests/*` | 性能场景、压测执行 |
| 测试计划 | 已迁移至任务中心(`/task-center`) | `campaigns` 路由已移除，进度通过 `GET /task-center/scheduled-tasks/:id/progress` 取得 |
| OpenAPI | `/api/docs/*` | API 文档 |
| 项目 | `/api/projects/*` | 项目作用域管理 |
| AutoTest 接口自动化 | `/api/autotest/api/*` | 模块/接口/用例/任务/报告 |
| AutoTest UI 自动化 | `/api/autotest/ui/*` | 页面/元素/步骤/用例/执行/执行机 |
| AutoTest APP 自动化 | `/api/autotest/app/*` | 设备/应用/模块/用例/步骤/执行（Appium 驱动） |
| AI 能力 | `/api/ai/*` | LLM 配置/对话/用例生成（接口/UI/功能用例） |
| 任务中心 | `/api/task-center/*` | 定时任务配置/启停/立即执行/执行记录与日志 |

## 数据库

SQLite 单文件（`api/data/app.db`）。**基础表 15 张**（下表），另有 AutoTest 改造新增的 40 张表（项目/接口/UI/AI/任务中心，见 `api/src/data/autotest-tables.ts`），含任务中心的 `scheduled_tasks`（定时任务配置）与 `task_executions`（执行记录）。

| 表 | 说明 |
|----|------|
| `cases` | UI 测试用例 |
| `executions` | 执行记录 |
| `reports` | 测试报告 |
| `elements` | 元素选择器库 |
| `environments` | 测试环境 |
| `schedules` | 定时任务 |
| `alerts` | 告警规则 |
| `modules` | 模块目录树 |
| `api_cases` | API 测试用例 |
| `api_executions` | API 执行记录 |
| `api_collection_runs` | API 集合执行 |
| `performance_scenarios` | 性能测试场景 |
| `performance_runs` | 性能执行记录 |
| `campaigns` | 测试计划 |
| `settings` | 全局配置（key-value） |

## AutoTest 改造

- 接口自动化与 UI 自动化按 AutoTest 功能模型重构（模块树/接口定义/两类用例/步骤快照/任务报告；页面/元素/页面步骤/执行机/Trace）。
- 旧数据迁移：`cd api && npm run build && node dist/migrate-autotest.js`（可重复执行；回滚调用 rollbackMigration 或按 source_table 清理）。
- **项目隔离与交互健壮性（易用性第一阶段）**：全平台 AutoTest 路由（接口/UI/APP/功能用例/任务中心/AI/环境配置）强制 `projectId` 校验——详情/更新/删除/执行/同步缺参统一返回 400，store 层不再提供全局 ID 回退；前端新增 `ProjectContextGate` 项目上下文门禁（业务页面挂载前先加载项目，失败可重试，无项目不发业务请求），全平台列表区分加载中/失败/空数据三态并提供重试，项目切换自动清理旧选择与进行中的响应（requestId 防覆盖）；接口调试支持 Body 覆盖（结构化/裸 JSON/文本/表单编码）、返回最终解析 URL 与提取变量；UI 批量执行按批次轮询至终态反馈。实施计划与排期见 `docs/specs/plans/2026-12-07-易用性第一阶段-实施计划.md`。
- **接口执行引擎（WHartTest 对齐）**：`api_interfaces` 表新增 `setup_hooks`/`teardown_hooks`/`variables`/`validators`/`extract`/`extract_meta` 六列（幂等补列，老库自动迁移）。执行器 `api-test-runner.ts` 支持路径参数替换（`{param}` / `:param`）、变量模板（`{{var}}` / `${var}` / `$var`）、**前后置 hook**（`node:vm` 受限沙箱执行，可注入自定义函数）、请求体类型扩展（none/json/text/form/form-data/binary），断言**比较器补齐至 18 种**（对齐 httprunner：eq/ne/gt/ge/gte/lt/le/lte/contains/contained_by/type_match/regex_match/startswith/endswith/str_eq/length_*），提取规则支持 `extract_meta.source`（response/request）。接口详情页新增 Variables / Setup Hooks / Teardown Hooks / Extract / Assert 配置页签并持久化。纯函数逻辑（路径参数、hook、提取 source）抽到 `api/src/autotest/payloads.ts`。
- **UI 真实执行引擎（WHartTest 对齐）**：`/api/autotest/ui/testcases/:id/run` 由 dry-run 升级为**真实 Playwright 执行**——`api/src/routes/autotest-ui-executor.ts` 装配用例步骤（用例步骤 → 页面步骤 → 步骤明细 → 元素）后驱动浏览器，支持 9 种定位策略 + **备用定位降级**（主 5s / 备用 2s）、**多层 iframe**（`>>>` / `>>` 逐层）、页面级操作（goto/reload/go_back/go_forward/wait/wait_load/wait_network/switch_tab/screenshot）、元素级操作（click/dblclick/right_click/fill/type/clear/check/uncheck/select/hover/focus/press/upload）、断言（visible/hidden/enabled/disabled/checked/text/value/contain_text/url/title/count）、**登录态注入**（`ui_auth_states` → storageState）、失败截图（`api/data/ui-screenshots/`）、**失败重试**（`error_retry`）、**批量并发执行**（`concurrency`）。执行为**后台异步**：`POST /run` 立即返回 `executionId`（status=1 执行中），完成后回写 `ui_executions`（status 2/3 + step_results + trace_data + screenshots）；执行记录页对「运行中」记录每 3s 自动轮询。步骤映射纯函数（定位/操作分类/断言类型/条件求值/自定义代码）抽到 `api/src/autotest/ui-step-mapping.ts`；自定义代码步骤以 JS 沙箱执行（本地 Node 技术栈等价实现，WHartTest 为 Python）。
- **AI 能力**：在「AI 能力 → LLM 配置」页配置 OpenAI 兼容 API（支持连接测试、从 API 自动获取模型列表），含提示词管理（内置 11 条测试平台模板库：需求评审/用例设计/用例评审等，可一键导入）与多会话对话——支持 **SSE 流式输出**、会话标题自动生成、会话批量删除；**Token 用量独立统计**（按天/按模块汇总，近 7 天展示，不随会话删除丢失）。接口管理页的「AI 生成」可基于接口定义生成用例并自动试跑修复（≤5 次）；页面管理的「AI 生成」可基于页面元素生成 UI 页面步骤与用例；**测试用例管理的「AI 生成」可基于需求描述智能生成功能用例**（预览 → 编辑 → 勾选 → 入库）。API Key 仅落库、接口不回传明文。
- **任务中心**（`/task-center`）：按项目配置定时任务，支持 UI 自动化 / 接口任务套件两类模块、一次性/每小时/每天/每周四种调度策略、失败重试、UI 失败自愈；可启用/关闭/立即执行，并查看执行记录与日志。服务启动自动恢复运行中的任务调度。
- **测试用例**（`/testcases`）：功能测试用例管理——5 级模块树、7 种测试类型（冒烟/功能/边界/异常/权限/安全/兼容）、P0-P3 等级、用例审核状态流转（待审核/通过/优化/优化待审核/不可用）、测试套件（组合用例 + 最大并发数）、Excel 导入导出（内置字段映射模板，模块按名称自动创建）、批量操作（创建/编辑/移动/删除/导出选中）、**三种执行模式**（对齐 WHartTest ExecuteTestCaseModal）：智能双模（先跑绑定的 UI 自动化用例，失败后 AI 诊断追加到执行日志）、仅执行 UI 脚本、纯 AI 探索（LLM 依据功能步骤生成结构化 UI 步骤并真实执行，可选「执行完成后生成并绑定 UI 用例」沉淀资产）；`testcases` 表新增 `execution_mode` 列（幂等补列）。
- **需求评审**（`/requirements`）：需求文档粘贴/导入 → **AI 模块拆分** → **六维评分评审**（完整性/清晰度/一致性/可测性/可行性/逻辑性，各 0-100 分）→ 问题清单（高/中/低优先级，逐条勾选解决）+ 专项分析报告；评审后台异步执行并轮询进度。对齐 WHartTest requirements app 的六维评审体系。
- **知识库 RAG**（`/knowledge`）：项目级知识库 → 文档入库（粘贴文本/Markdown/**URL 抓取**）→ **按段落边界智能分块**（可配 chunk_size/chunk_overlap）→ **BM25 稀疏检索**（中文 2-gram + 拉丁词元分词，无需向量数据库依赖）；检索历史留痕，`knowledge_chunks.vector_id` 字段预留 embedding 升级。对齐 WHartTest knowledge app 混合检索中的 Sparse 通路。
- **MCP 工具集成**（`/mcp`）：注册远程 MCP 服务器（**streamable-http / SSE** 传输，JSON-RPC 2.0：initialize → tools/list → tools/call）→ **工具发现同步** → **HITL 人工审批门禁**（服务器级/工具级两级配置，审批请求 30 分钟过期自动失效，批准后才放行调用）；认证头回显脱敏。对齐 WHartTest mcp_tools app。
- **Skill 沙箱**（`/skills`）：Skill 导入（粘贴 SKILL.md / **ZIP 安全解压**：防 Zip Slip / 符号链接 / zip bomb）→ SKILL.md frontmatter 解析 + 入口脚本发现 → **沙箱执行**（启动器白名单 python/node、npx 因会联网下载执行任意包而整体拒绝、拒绝内联代码 `-c/-e`、拒绝 `python -m pip/http.server` 等危险模块与运行期装包、不经 shell 解释命令、剥离平台机密的 env 白名单 + 危险变量（NODE_OPTIONS/PATH/LD_PRELOAD 等）覆盖黑名单、超时整组回收、输出上限）。对齐 WHartTest skills + skill_exec_guard 三层防护。
- **APP 自动化**（`/app-automation`）：移动端测试——设备管理（真机/模拟器，Appium 通过 UDID 定位）、应用管理（APK/IPA 包名 + 启动 Activity）、模块树 + 步骤化用例（9 种动作：启动/点击/输入/滑动/返回/等待/断言/截图/关闭，7 种定位策略）、执行入口（**演练模式**不连设备仅校验步骤并生成记录；真机模式通过 Appium WebDriver 协议驱动）、执行记录（步骤明细 + 日志 + 截图）、批量执行。
- 数据清理（仅保留种子数据）：`cd api && npx tsx src/clean-data.ts`，加 `--dry-run` 可先预览将删除的行数；已自动备份 `api/data/app.db.bak-clean-*`。

## 环境变量

| 变量 | 说明 | 默认值 |
|------|------|--------|
| `PORT` | 后端端口 | `3001` |
| `HOST` | 后端监听地址。**默认 `127.0.0.1`（仅本机可访问）**；需要局域网访问（如本地执行器、远程浏览器）时显式设置 `HOST=0.0.0.0`，并自行做好访问控制 |
| `AUTOTEST_ALLOW_PRIVATE_TARGETS` | 设为 `1` 时放行对内网/私有地址的出站请求（也可在 `api/` 目录放置 `allow-private-targets` 空标记文件），影响录制/自动识别/压测目标/LLM 地址/MCP/Webhook 等所有服务端出站请求的 SSRF 防护 | 未设置（默认拒绝内网） |

## 构建

```bash
# 前端
npm run build

# 后端
cd api && npm run build
```

## 项目结构

```
├── api/                        # 后端
│   ├── src/
│   │   ├── routes/             # 路由模块（31 个，含 autotest-*.ts 接口/UI/AI 改造路由）
│   │   ├── autotest/           # AutoTest 纯函数辅助（接口详情等）
│   │   ├── data/db.ts          # 数据库（SQLite + 建表 + 种子数据）
│   │   ├── browser.ts          # Playwright 浏览器控制
│   │   ├── scheduler.ts        # 定时调度（旧 schedules）
│   │   ├── task-center-scheduler.ts # 任务中心调度（4 种策略 + 重试 + 执行分派）
│   │   ├── routes/task-center.ts    # 任务中心路由（15 条端点）
│   │   ├── case-execution.ts   # 用例执行引擎
│   │   ├── api-test-runner.ts  # 接口测试执行器
│   │   ├── api-doc-parsers.ts  # 接口文档解析（多格式导入）
│   │   ├── api-doc-exporters.ts  # 接口文档导出（多格式）
│   │   ├── migrate-autotest.ts # 旧数据迁移（可重复/可回滚）
│   │   └── openapi.ts          # OpenAPI 自动生成
│   └── data/app.db             # SQLite 数据库文件
├── src/                        # 前端
│   ├── pages/                  # 页面组件（41 个）
│   │   ├── api-testing/        #   接口自动化（10 个）
│   │   ├── ui-automation/      #   UI 自动化（10 个）
│   │   ├── app-automation/     #   APP 自动化（设备/应用/用例/执行，4 个）
│   │   ├── task-center/        #   任务中心（定时任务配置 + 执行记录）
│   │   ├── ai/                 #   AI 会话 / 配置（2 个）
│   │   └── recorder/           #   录制器模块（组件 + hooks + 脚本生成）
│   ├── components/             # 通用组件（api/、ui/）
│   └── store/                  # Zustand 状态管理（project / element）
├── local-runner-package/       # 本地执行器（远程节点跑用例）
└── 启动.bat                    # 一键启动前后端
```
