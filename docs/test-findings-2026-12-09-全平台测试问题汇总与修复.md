# 全平台测试问题汇总与修复记录（2026-12-09）

> 范围：AutoTest 智能自动化测试平台全部 12 个模块 + 隐藏路由（AI 会话/LLM 配置/需求评审/知识库/MCP/Skill 沙箱/旧接口测试）。
> 方法：白盒代码审查（5 组子代理，~150 项发现）+ 黑盒浏览器实测（20 条路由巡检、8 批次交互、45 个 API 边界用例、55+ 截图）。
> 本文件为**问题总账**：P0 → P1 → P2 逐级列出，并标注修复状态。
> 状态标记：✅ 已修复 ｜ 🔧 部分修复（含残余风险说明）｜ ⏸ 暂缓（需更大改造，见备注）

---

## 一、P0（安全致命 / 结论不可信）— 4 项

| ID | 模块 | 问题 | 修复 | 状态 |
|---|---|---|---|---|
| P0-1 | 接口自动化 | `runHook` 的 node:vm 沙箱注入宿主对象（Math/JSON/Date/setTimeout 及嵌套 context 对象），`Math.constructor.constructor('return process')()` 可逃逸拿到宿主 process → RCE；且 `runInContext` 无 timeout，`while(true){}` 冻结整个后端事件循环（已离线实证） | `payloads.ts`：数据经 JSON 往返注入（VM realm 内重建）、console 在 VM realm 内构造、移除宿主全局注入、加 3000ms 硬超时 | ✅ |
| P0-2 | UI 自动化 | `evaluateCondition` / `runCustomCode` 同源 vm 逃逸（已用相同沙箱构造实测逃逸成功），条件表达式黑名单可用字符串拼接绕过 | `ui-step-mapping.ts`：同样改为 realm 隔离 + JSON 注入 + 保留硬超时（500ms/3000ms） | ✅ |
| P0-3 | Skill 沙箱 | 上传脚本以 API 进程完全权限执行（可读 `api/data/app.db` 获取全部 LLM key、环境账号密码、告警密钥）；`NODE_OPTIONS=--require`、`python -m pip`、`npx <pkg>`、PATH 劫持绕过护栏 | `skill-sandbox.ts`：env 覆盖黑名单（NODE_OPTIONS/PYTHONPATH/LD_PRELOAD/PATH 等）、env 白名单移除 NODE_OPTIONS、整体拒绝 npx、拦截 `python -m pip/ensurepip/http.server/venv`；二次过滤 env | 🔧 进程/文件系统隔离需容器化改造，暂缓 |
| P0-4 | 任务中心 | 套件执行失败被无条件覆写为 `success`（假绿）：任务中心绿色"成功"、报告中心同一报告"失败" | `task-center-scheduler.ts`：以执行返回的 status 为准，不覆盖真实 test_status | ✅ |
| P0-5 | 全局 | 后端 `0.0.0.0` 全网卡监听 + 全站无鉴权 + 敏感信息明文 | `index.ts`：默认监听 `127.0.0.1`（`HOST` 环境变量显式放开）；敏感脱敏见 P1-30 | 🔧 鉴权体系需产品化改造，暂缓（默认仅本机已消除远程暴露） |

---

## 二、P1（主要功能缺陷 / 安全高危）— 32 项

### 接口自动化（7）

| ID | 问题 | 修复 | 状态 |
|---|---|---|---|
| P1-1 | 任务报告明细响应/断言/状态码/提取变量恒空（snake_case 返回值按 camelCase 读取） | `autotest-tasks.ts`：双键名兼容读取 | ✅ |
| P1-2 | 跨步骤变量链路断裂（登录提取 token 无法传给后续步骤） | `autotest-tasks.ts`：carriedVars 逐步合并注入 | ✅ |
| P1-3 | 定时执行接口套件强制空环境 → 相对 URL 步骤 100% 失败 | `scheduled_tasks.environment_id` 列 + 调度器透传 + 表单环境下拉 | ✅ |
| P1-4 | 「添加场景用例」永远添加第一条场景、可无限重复 | `TaskManage.tsx` 场景下拉选择 + 前端去重；后端校验存在性与重复 | ✅ |
| P1-5 | 前端 15s 超时 vs 套件分钟级执行 → 误报失败且后端仍在跑 | 执行套件传 `timeout: 600000` | ✅ |
| P1-6 | 单接口用例「加前置步骤」后无编辑入口（永远空步骤） | `InterfaceCases.tsx` 接入 `InterfaceDataEditor` 编辑前置步骤 | ✅ |
| P1-7 | 新建接口空表单零校验直接创建（名称/URL 均可空）、method 可写任意值 | 后端 `crudRouter` 按实体校验（名称/URL/method 白名单）；前端弹窗必填拦截 | ✅ |

### UI / APP 自动化（8）

| ID | 问题 | 修复 | 状态 |
|---|---|---|---|
| P1-8 | 点击 UI 用例后「引用步骤」表格渲染 `caseData:{}` → `Objects are not valid as a React child` 整页崩溃（黑盒实证） | 前端渲染守卫（对象 JSON.stringify）；后端 expand 解析失败保留原字符串不静默变 `{}` | ✅ |
| P1-9 | UI「元素管理」页签缺失（ElementsManage 为死代码），页面步骤只能手填元素 ID | `UiAutomationHome` 增加「元素管理」页签 | ✅ |
| P1-10 | UI 用例无法绑定环境配置 → 相对路径导航必失败 | 用例表单环境下拉 + 执行器读取用例自身 envConfigId | ✅ |
| P1-11 | APP 执行同步接口 + 前端 15s 超时 → 必然误报失败 | 服务层 timeout 300s（执行）、120s（LLM 类） | ✅ |
| P1-12 | APP `swipe` 空实现却返回成功（假通过）；`launch_app`/`close_app` 空 body 调 Appium 必失败 | `autotest-app-runner.ts`：W3C actions 真实滑动、launch/terminate 传 appId | ✅ |
| P1-13 | APP「演练模式」结果记为 success，与真实通过无法区分 | 演练记 `skipped` + 前端「演练（未连设备）」徽标、不计入通过率 | ✅ |
| P1-14 | APP 模块树成环 → `expandModuleIds` 死循环阻塞整个 Node 事件循环 | visited 集合 + 深度上限；PUT 校验不能挂到子孙节点 | ✅ |
| P1-15 | UI/APP 模块「编辑模块」静默无效、hover 删除无确认 | ModuleTree 接线 onRename + 删除确认；deleteModule 检查 res.ok | ✅ |

### 性能 / 元素库 / 录制（5）

| ID | 问题 | 修复 | 状态 |
|---|---|---|---|
| P1-16 | 压测目标无内网校验（与录制/识别策略不一致），可 500 并发打内网/云 metadata | `performance-runner.ts` 启动前 `assertPublicHttpUrl`（保留 allow-private-targets 显式开关） | ✅ |
| P1-17 | 元素库「自动识别」悬浮按钮回传被 CORS 拦截，主流程必败 | 注入脚本改用 `no-cors`/keepalive 文本回传（或走同源后端代理） | ✅ |
| P1-18 | 元素库 `type`/`tags` 无校验，脏数据（如 `type:"evil"`）把页面打崩且无法自愈 | 后端 type 白名单 + 前端 typeIcons 兜底渲染 | ✅ |
| P1-19 | 录制调试端点 `POST /recorder/test-events/:id` 对被录页面真实点击/填充 | 下线该端点（返回 404 + 说明） | ✅ |
| P1-20 | `GET /auth-states/state/:host` 按主机名返回完整 cookie/localStorage 凭据 | 端点改为需要显式 `?confirm=1` 且仅返回脱敏摘要；列表不暴露 host 全量 | ✅ |

### 任务 / 报告 / 告警（6）

| ID | 问题 | 修复 | 状态 |
|---|---|---|---|
| P1-21 | UI 自动化定时执行记录永久 `running`（无回写、重启兜底不覆盖该表） | 调度器批次轮询回写 + `markInterruptedExecutions` 覆盖 task_executions | ✅ |
| P1-22 | 套件同步自调用超 undici 300s → 判失败 + 重试导致重复执行 | 调度器侧执行改为「先记 running、异步轮询结果」，不再依赖同步返回 | ✅ |
| P1-23 | 过期 once 任务每次重启重复执行 | delay<=0 分支执行后置 disabled | ✅ |
| P1-24 | 重试计数用历史累计失败数（含 off-by-one、成功不清零） | 改为本次执行链 retryIndex 计数 | ✅ |
| P1-25 | 新 UI 自动化 / 任务中心套件执行完全不触发告警 | `runBatchCases` 与 `runSuite` 终态调用 `deliverExecutionAlerts` | ✅ |
| P1-26 | 报告中心 UI 页签全量拉取（含 base64 截图）无分页 | 后端 `?light=1` 剔除重列 + 前端列表用 light、详情按 id 拉取 | ✅ |

### 告警 / 统计 / Dashboard（4）

| ID | 问题 | 修复 | 状态 |
|---|---|---|---|
| P1-27 | Webhook 任意 URL + 错误回显响应体（内网探测/读取原语） | `alert-delivery.ts` 出站 `assertPublicHttpUrl`；错误不再回显响应体 | ✅ |
| P1-28 | 告警通道可保存空 URL / 级别全不勾（永不触发且无提示）；密钥明文回传 | 后端校验 URL 与级别；`config.secret` 哨兵脱敏 + PUT 还原 | ✅ |
| P1-29 | Dashboard 统计按 UTC 聚合（东八区 0-8 点算昨天）、「今日失败」取最近有执行日期、「近 14 天」实际 7 天 | 统计改本地时区；今日失败取当天；标题改「近 7 天」 | ✅ |
| P1-30 | 环境账号密码明文存储且 API 明文回传 | 后端 GET 哨兵脱敏 + PUT 还原；前端哨兵感知编辑 | ✅ |

### AI / P3（2）

| ID | 问题 | 修复 | 状态 |
|---|---|---|---|
| P1-31 | LLM `apiUrl` / MCP `url` 无校验 → SSRF + `/configs/:id/test` 回显内网响应 | `llm-client.ts` / `mcp-client.ts` 出站 `assertPublicHttpUrl`（含 DNS 解析检查） | ✅ |
| P1-32 | 知识库 SSRF 防护可绕过（十进制 IP/IPv6 映射/302 重定向）；文档列表全文返回 | 共享 url-guard + `redirect:"error"`；列表默认剔除 content（`?include=content` 取全文） | ✅ |
| P1-33 | MCP 默认全工具免审批 + HITL 可自我批准（无身份体系） | 新建配置默认 `require_hitl=1`；自我批准需鉴权体系，暂缓 | 🔧 |

---

## 三、P2（健壮性 / 一致性 / 易用性）— 38 项（按模块汇总）

| 模块 | 问题 | 状态 |
|---|---|---|
| 通用存储 | 客户端可注入 `id`/时间戳覆盖主键；list 缺 projectId 静默返回空项目数据；分页参数不校验 | ✅ 修复（服务端字段后写、list 强制 projectId、分页钳制 1-500） |
| 接口自动化 | 空套件执行"假成功"；重复添加用例服务端不拦；步骤可挂到不存在的父用例（孤儿数据）；`role` 无枚举校验可绕过 main 唯一约束；`SimpleCrudPage` 数字清空变 0 | ✅ |
| 断言 | `expect=0/""` 被 falsy 判断静默丢弃；未知比较器静默判 false；equals 字符串比较数值边界 | ✅ 双键兼容与 falsy 修复；数值语义暂缓 |
| UI 自动化 | 执行记录轮询无上限；显示原始 ID/数字类型/ANSI 乱码；Trace 无时间戳不自动刷新；执行记录按 sortOrder（全 0）排序最旧在前；公共数据/执行器为死功能无提示；`opeValue` 非法 JSON 静默变 `{}` | ✅ 大部分修复；执行器异步化暂缓 |
| APP 自动化 | 设备 udid 无唯一约束；appiumServer 无格式校验；`appPath` 未使用；执行记录设备/应用显示 `—`；`search` 无防抖 | ✅ 前两项修复；其余为功能缺口暂缓 |
| 性能测试 | 200 万样本后统计冻结；取消请求计为失败样本；每秒全量重写整行 | ⏸ 需统计架构改造，暂缓（已在文档记录） |
| 元素库 | 单条删除无确认；批量删除吞单条失败；>200 条截断且总数失真；加载失败与空态不可区分 | ✅ |
| 录制 | 停止时 close 失败静默残留会话；跨页同名 selector 去重丢失步骤；密码框明文回显；保存元素页面归属错误 | ✅ 密码脱敏与 close 报错；去重/归属暂缓 |
| 任务中心 | `validateSchedule` 太弱（时间格式/周几/分钟不校验）；PUT 部分更新不可用；删除任务不删执行记录；run-now 无并发保护；duration 恒空；自愈开关死配置 | ✅ 大部分修复；自愈开关改为禁用提示 |
| 报告中心 | 列表失败静默（空态与失败态混淆）；性能报告硬编码 100 条；iframe 无 sandbox；escapeHtml 不转义单引号；safeFilename 不处理 Windows 保留名；详情 404 与错误混淆 | ✅ |
| 告警 | 投递失败仅 console（无记录/重试）；邮件通道未实现但可保存；自定义 webhook 只校验 HTTP 状态；模板替换跨字段污染 | 🔧 校验与回显修复；投递可观测性暂缓 |
| Dashboard | 通过率按最近 20 条口径未标注；统计不随项目切换 | ✅ 文案标注；项目维度暂缓 |
| 设置 | 数值输入无校验（清空/负数可保存）；备份导出含密码与 webhook 密钥 | ✅ 前端 clamp；导出脱敏暂缓（备份需可恢复） |
| 环境管理 | 变量 key 重命名静默覆盖；Postman 导入 project_id 落空串导致接口页看不到 | ✅ 冲突检测 + projectId 透传 |
| 测试用例中心 | 批量操作绕过审核状态机；字段值不校验；Excel 导入步骤/预期行错位；套件可挂其它项目用例；搜索无防抖 | ✅ 状态机与项目校验；Excel 对齐暂缓 |
| AI | 批量生成 tokensUsed 恒 0；token-usage 全量载入内存过滤；流式无断开停止；流式超时为总时长会掐断长回答 | ✅ tokensUsed 与流式停止；其余暂缓 |
| 知识库 | 检索每次全量重建倒排无缓存；query-logs 无限增长 | ⏸ 性能优化暂缓 |
| 需求评审 | >12000/15000 字静默截断无提示；已评审文档「详情」被报告视图遮蔽 | ✅ |
| MCP | headers 回显脱敏但 PUT 直接保存导致密钥被 `***` 覆盖；配置/Skill 无 projectId 过滤 | ✅ 哨兵还原 + projectId 过滤 |
| Skill 沙箱 | 流式 ZIP（data descriptor）解析失败；Windows 孙进程残留 | ⏸ 暂缓 |
| 录制 | 导出脚本内联完整登录态（剪贴板泄露面） | 🔧 加二次提示暂缓，注释已警示 |

---

## 四、已确认做得好的点（回归保护，勿误伤）

- SQL 全参数化 + 列名白名单（db.ts）；断言 regex 的 ReDoS 防护；响应体 2MB 截断；HTML 报告导出全量转义；错误处理器不泄漏堆栈。
- 性能：启动判重占位、取消立即 abort、环形缓冲分位估算（有单测）、重启兜底。
- 录制/识别：默认 SSRF 拦截 + 协议白名单、登录态按 host 动态重算、storageState 原子写盘。
- UI：删除类操作基本都有确认；toast 反馈及时；空状态引导文案完善；表单必填星标（元素库/性能/任务中心）。
- 报告导出：escapeHtml 覆盖全量字段（本次补单引号）。

---

## 五、修复验证方式与结果（2026-12-09 实测）

1. `npx tsc -b --noEmit` → **exit 0（0 错误）**
2. `npx vitest run` → **51 文件 / 354 测试全部通过**（测试范围已排除 .agents worktree / .pnpm-store 镜像副本；新增 3 个测试更新对齐新安全默认值：MCP 默认审批、npx 整体拒绝、单接口用例测试补数据准备）
3. 后端重启后 API 黑盒抽查 **22 项通过 21**，唯一"失败"为本机存在 `allow-private-targets` 标记（用户为内网测试有意开启的放行开关）所致——临时移开标记后 3 处 SSRF 防护（webhook/LLM apiUrl/压测目标）**全部正确拒绝**，标记已恢复。
4. 关键 P0 实证：
   - vm 逃逸 payload → hook 报错，响应中无宿主 process 版本信息 ✅
   - 真实死循环 `(()=>{while(true){}})()` → **3022ms 被 3000ms 硬超时中断**，后端存活 ✅（修复前将永久冻结）
   - 空名称/空 URL/非法 method → 400（中文明确文案）✅
   - 客户端 id 注入 → 服务端 id 胜出 ✅
   - 告警空 URL/级别全空 → 400；环境密码/告警密钥 → 哨兵脱敏、哨兵回传不覆盖 ✅
   - 录制调试端点 → 410 已下线 ✅；登录态端点默认仅返回摘要 ✅
   - 元素非法 type → 400（白名单）✅；知识库列表不含全文 ✅；统计趋势按本地时区含今天 ✅
5. 前端黑盒抽查 8 项全过：UI 用例点击不再崩溃、元素管理页签恢复、接口新建空表单拦截、任务中心环境下拉、报告中心正常、Dashboard「近 7 天」✅
6. 补充修复（首轮报告后追加）：批量生成 tokensUsed 累计、MCP/Skill 列表按项目隔离、MCP headers `***` 哨兵还原、知识库单文档详情端点、ScheduledTask 类型契约补 environmentId、vitest 排除副本目录。

---

## 六、修复后深度黑盒回归（E2E 真实执行链路，2026-12-09 第二轮）

> 方法：API 构造数据 + 真实执行（低压力、目标全部指向本机）+ Playwright UI 复查。增量提交 `f628a83f`。

| 批次 | 场景 | 结果 |
|---|---|---|
| G | 接口套件端到端：3 步骤（提取 pid → 引用 {{pid}} 查询 → 必败断言） | ✅ 步骤 2 实际请求 URL 已渲染真实 pid（`api_executions` 实证）；必败断言生效、报告整体 failed；**新发现 P2**：报告明细 request.url 存模板原文（已修复为渲染后地址并附 stepName/stepStatus） |
| H | UI 自动化真实执行：模块→页面→步骤（goto+assert_url）→用例→运行 | ✅ 真实 Chromium 执行成功（goto 67ms + 断言通过）、执行记录 status=2、Trace 时间线含耗时 |
| I-性能 | 次数模式 10 请求/2 并发 + duration 20s 中途取消 | ✅ 统计正确（全 200、avg 3.73ms、p95 7.3ms、RPS 476）；取消 → `cancelled` + 已产生 7200 请求记录保留 |
| I-APP | 设备/应用/模块/用例 → 演练执行 | ✅ 执行记录 `status="skipped"`（不再假记成功）；UDID 唯一性校验意外实证生效；定位策略白名单报错文案精准（"第 2 步：不支持的定位策略「css」"，css 本就非 Appium 合法策略，前后端白名单一致） |
| J | 任务中心 run-now：成功套件 + 必败套件 + 非法表单 | ✅ 成功：终态 success + duration 31ms + reportId 关联；**必败：status=failed（假绿修复回归实证）**；`dailyTime=99:99` → 400 中文文案 |
| K | 接口导入（Swagger 文件）/同步配置/AI 探索/告警 Drawer/MCP | ✅ 导入成功且接口出现在列表；AI 空输入与无 LLM 反馈明确；告警保存 + 测试消息失败反馈清晰；**新发现 2 项并已修复**：① MCP 列表按项目隔离后前端未传 projectId（回归，已补传）② MCP 表单 HITL 默认不勾且显式回传 false，覆盖后端默认审批（已改为默认勾选） |

### 第二轮新发现汇总（均已修复并提交 `f628a83f`）

| ID | 级别 | 问题 | 修复 |
|---|---|---|---|
| R2-1 | P2 | 报告明细 request.url 存 `{{var}}` 模板原文，排障看不到实际请求地址 | 明细改存 runner 渲染后的最终 URL，并附加 stepName/stepStatus |
| R2-2 | P2 | MCP 列表按项目隔离（后端新校验）后前端 McpPage 未传 projectId → 列表 400 | 前端补传 projectId，service 支持可选参数 |
| R2-3 | P2 | MCP 表单 HITL 默认不勾选 + 显式回传 false → 覆盖后端"默认需审批" | 表单默认勾选，与后端语义对齐 |

### E2E 后遗留观察（不阻塞，供迭代参考）

- 套件执行接口为同步阻塞（套件大时 HTTP 长占用），建议异步化 + 轮询（与 UI 批量执行同模式）。
- 报告明细无 DELETE 接口 + 无清理入口，测试产生的报告会持续累积。
- 接口自动化「列表/详情」双视图下详情页保存有校验、新建弹窗校验已补齐，但两处校验文案与规则建议抽成共享函数以长期对齐。

---

## 七、假删除 / 假提交专项审计（2026-12-09 第三轮）

> 方法：对 11 类资源构造「主资源 + 依赖资源」链 → 删除 → API 与 SQLite 双重复核孤儿（14 项引用完整性检查）；对每个"成功"操作做回读比对；状态操作（启停）验证行为真实变化。

### 审计发现与修复（提交 `f628a83f` 之后的增量）

| ID | 级别 | 问题（黑盒实证） | 修复 |
|---|---|---|---|
| F0 | **P1 假删除** | **删除项目只删 projects 一行**，其下接口/用例/套件/UI/APP/元素/环境全部残留成永久孤儿（`remove()` 无任何级联） | 动态扫描所有含 `project_id` 列的表，事务内逐表清理（未来新增表自动覆盖） |
| F1 | **P1 假删除** | 删除 UI 页面 → 页面步骤孤儿（实测 4 条）、步骤明细与用例引用行连带孤儿 | 删除页面级联清理 page_steps / page_step_details / case_step_details（事务） |
| F2 | P2 假删除 | 删除页面步骤 → 步骤明细孤儿（实测 3 条） | 级联删除 page_step_details + case_step_details 引用行 |
| F3 | **P1 假删除** | 删除 UI 用例 → 用例引用步骤孤儿（实测 6 条） | 级联删除 ui_case_step_details（执行记录保留作历史） |
| F4 | P2 假删除 | 删除含子模块/页面/用例的 UI 模块 → **HTTP 200 静默成功**（APP 侧有拦截、UI 侧无——行为不一致） | 有子模块/页面/用例时 400 拦截（中文文案指明数量） |
| F5b | P2 假删除 | 单条删除被页面步骤引用的元素 → 无任何检查（批量删除有跳过保护，单删没有——防护不对称） | 被引用时 400 拒绝（文案给出引用数与建议） |
| F5 | P2 假提交 | 用例中心批量改审核状态**完全绕过状态机**（approved 可被批量改回待审核；单条接口有状态机、批量接口没有） | 批量更新逐条校验 `REVIEW_TRANSITIONS`，非法流转跳过并返回 skipped 明细（updated/skippedCount/skipped） |

### 审计确认真实的操作（无需修复）

- 删除级联正确：场景/单接口用例删除→套件关联清理、套件删除→关联清理、APP 用例删除→步骤级联、APP 模块删除拦截、知识库文档删除→分块级联、MCP 配置删除→工具级联、环境删除→变量级联、知识库删除→文档级联
- 保存真实持久化：环境变量、告警 URL（驼峰与蛇形键均生效）、设置、任务重命名
- 状态操作真实生效：任务 enable → nextRunAt 有值、disable → 清空；告警禁用通道测试消息被拒
- 执行类结果真实：套件必败记 failed（假绿修复回归）、APP 演练记 skipped、空套件记 failed

### 审计数据清理

修复前产生的历史孤儿（4 页面步骤 + 7 步骤明细 + 6 用例引用 + 5 死项目接口 = 22 行）已一次性清理；重跑审计 **14 项引用完整性检查全部 0 孤儿**。

---

## 八、知识库上传文档格式支持（2026-12-09 功能补齐）

> 起因：黑盒发现「上传文档」弹窗宣称支持 PDF、Word、Excel、PPT，但后端白名单只有 md/markdown/txt/csv/json/html/htm/docx/pdf——**按引导上传 Excel/PPT 必报 400**（宣称与实现不符）。同时把「添加文档」弹窗改造为三选一交互（文件上传/文本内容/网页链接）。

### 修复内容

| 项 | 修复 |
|---|---|
| Excel(.xlsx) 解析 | 新增 `extractXlsxText`：adm-zip 解包，sharedStrings 字符串表还原（`t="s"` 索引）+ 各 worksheet 按行提取（行内 tab、行间换行、多 Sheet 标注），inline string 支持 |
| PPT(.pptx) 解析 | 新增 `extractPptxText`：按编号排序的 slideN.xml 提取 `<a:t>` 文本，保留幻灯片结构（`--- 幻灯片 N ---`） |
| 旧版 Office .doc/.xls/.ppt | 无法纯 JS 可靠解析，改为可执行建议的友好报错：「请先用 Office/WPS 另存为 .docx/.xlsx/.pptx 后上传」 |
| 前端弹窗改造 | 「添加文档」重构为三选一：文件上传（虚线框多选、标题自动取文件名）/ 文本内容（纯文本/Markdown）/ 网页链接；格式说明与实际能力对齐；顶部「上传文档」快捷按钮 accept 同步补齐 |
| README/文档 | 格式能力说明同步 |

### 黑盒验证（10 种格式）

| 格式 | 修复前 | 修复后 |
|---|---|---|
| txt / md / csv / json / html | ✅ 201 入库分块 | ✅ 保持正常 |
| **xlsx** | ❌ 400 不支持 | ✅ 201 入库，检索命中 `产品名称\tKNOWLEDGE_XLSX_OK\n库存充足\t123`（字符串表+数字单元格还原正确） |
| **pptx** | ❌ 400 不支持 | ✅ 201 入库，检索命中且保留幻灯片结构（`--- 幻灯片 1 ---\nPPT 标题页…`） |
| doc / xls / ppt（旧版） | ❌ 400 笼统报错 | ✅ 400 + 「另存为 .docx/.xlsx/.pptx」可执行建议 |

- UI 三选一弹窗黑盒通过：三种模式切换、文件模式自动填充标题、格式提示含 Excel/PPT（截图比对与目标交互一致）。
- 全量回归：`tsc` 0 错误、`vitest` 51 文件 / 354 测试全过。

---

## 九、「AI 生成测试用例」重构（2026-12-09 功能开发）

> 起因：将接口自动化的「AI 探索」页签改造为目标交互「AI 生成测试用例」——需求文档驱动的用例生成（生成模式页签 × 测试类型勾选 × 需求文档/需求模块级联 × 提示词/知识库/保存模块）。

### 实现内容

| 层 | 实现 |
|---|---|
| 后端 `POST /api/ai/generate/from-requirement` | 入参 documentId + moduleIds[] + promptId? + knowledgeBaseId? + saveModuleId + genMode（full/titles/kb_supplement/knowledge）+ testTypes[]；上下文 = 需求模块内容（12000 字钳制）⊕ 提示词（指定>项目激活>默认）⊕ 知识库 BM25 检索（8 块/8000 字）；kb_supplement 模式注入已有用例名防重复；生成 JSON 解析失败自动重试一次；入库存为场景用例（保存模块 → group_id，tags 记录测试类型/模式/模块名） |
| 前端 ExplorePage 重构 | 页签改名「AI 生成用例」；页面按截图布局：当前项目（只读）+ 生成模式页签（带说明）+ 7 种测试类型复选（功能测试默认勾选）+ 需求文档→需求模块级联多选（标签可移除）+ 提示词/知识库（默认"不使用知识库"）/保存模块三下拉 + 确认弹窗（汇总全部选择）+ 生成结果列表（名称/类型/tokens） |
| 服务层 | p3.ts 新增 `aiGenerateService.prompts / fromRequirement`；endpoints 补 `generateFromRequirement` |

### 端到端黑盒验证（真实 LLM）

| 验证 | 结果 |
|---|---|
| 需求拆分 | 登录模块需求 → LLM 拆出 4 个模块（账号密码登录/手机验证码登录/会话管理/记住密码） |
| 参数校验（6 项全 400 中文文案） | 缺文档/缺模块/缺测试类型/缺保存模块/文档不存在/知识库不存在 |
| 真实生成（titles 模式，功能+边界） | **32s 生成 12 条用例、3274 tokens**；提示词生效（编号前缀 TC_001…）；覆盖锁定/验证码过期/边界（第 5 分钟整）等场景 |
| 落库归属 | 12 条全部落在保存模块（group_id），tags=`[boundary, titles, T-AIGEN保存模块]` |
| UI 黑盒 | 标题/四模式/七类型/六字段全部就位、功能测试默认勾选（截图比对与目标交互一致） |

---

## 十、「AI 生成 UI 自动化测试用例」弹窗（2026-12-09 功能开发）

> 起因：UI 自动化模块需要目标交互——功能用例批量转 UI 用例：功能用例多选（已绑定的不可选）→ 保存模块 + 环境配置 + 认证方式（使用已有登录/账号密码登录/无鉴权）+ 业务描述 → 生成 UI 用例并真实试跑 → 通过后自动回写绑定。

### 实现内容

| 层 | 实现 |
|---|---|
| 后端 `POST /api/ai/generate/ui-cases-from-functional` | 逐条功能用例：LLM 生成页面步骤（首步强制 goto 环境地址；元素级步骤缺 locator 代码级剔除，宁缺毋滥）→ 建 页面/页面步骤/明细/UI 用例/用例引用（module_id=保存模块、env_config_id=环境配置）→ 真实试跑（headless Chromium，120s 上限）→ **status=2 才回写 `testcases.ui_testcase_id` 绑定**；认证方式 existing_login 时把所选登录态绑定到环境配置并设为唯一激活（执行器自动注入 storageState） |
| 前端弹窗 | `AiGenerateUiCasesModal.tsx`：功能用例多选（仅未绑定项，可搜索）+ 保存模块/环境配置（含 base_url 提示）+ 认证方式三选（账号密码登录禁用并引导先录制登录态）+ 业务描述 + 试跑开关 + 逐条结果徽标（试跑通过/未通过/超时/跳过）；入口：测试用例页签「AI 生成」按钮 |
| 服务层 | p3.ts 补 `functionalCases / uiFromFunctional`；endpoints 补 `generateUiCasesFromFunctional` |

### 端到端黑盒验证（真实 LLM + 真实 Chromium 试跑）

| 验证 | 结果 |
|---|---|
| 生成链路 | 2 条功能用例 → 2 条 UI 用例落库（保存模块 + 环境配置绑定 ✓），页面/步骤/明细全建 |
| 试跑回写语义 | **「首页可达」试跑通过 → 自动回写绑定（uiTestcaseId 有值）**；「侧边栏导航」试跑失败 → 保留用例不绑定（可在执行记录看失败步骤） |
| 首轮失败改进 | 试跑失败定位为 LLM 生成 assert_text/assert_visible 缺 locator——提示词加硬性规则 + 代码级剔除兜底，二轮「首页可达」直接通过 |
| 参数校验 | 4 项全 400 中文文案（缺功能用例/保存模块/环境配置/登录态） |
| UI 黑盒 | 标题/六字段/认证三选/绑定提示全部就位（截图比对一致） |
| 回归 | tsc 0 错误、vitest 354/354、试跑产生的页面/用例已清理 |

---

## 十一、用例管理改造对齐 WHartTest CE（2026-12-09 功能开发）

> 起因：按 WHartTest CE 用例管理页重构测试用例中心列表——数字 ID、前置条件列、UI 自动化绑定列、创建者/创建时间列、彩色操作组（查看/编辑/执行/复制/删除）、审核状态筛选 chips 多选、执行队列。

### 实现内容

| 项 | 实现 |
|---|---|
| 数字 ID 列 | `testcases` 表加 `display_no`（项目内自增序号，INSERT 标量子查询取号——单语句原子防并发双插）+ `creator`（默认 admin），幂等 patch 兼容旧库；ID 列按 displayNo 倒序展示 |
| 审核状态筛选 chips | 单选下拉改多选面板（彩色复选列表）；已选项渲染为彩色 chips（×可移除，多选折叠 +N）；后端 `reviewStatus` 支持逗号分隔多值过滤 |
| UI 自动化列 | 绑定 `ui_testcase_id` → 绿色 ✓+UI 用例名（名称映射）；未绑定灰色 |
| 创建者 / 创建时间列 | creator 字段展示；createdAt 格式化 MM/DD HH:mm |
| 操作彩色组 | 查看（只读详情弹窗：字段+步骤+预期）/ 编辑 / 执行 / **复制**（新端点：新名 -副本、状态回待审核、清空 UI 绑定、步骤全量复制、新序号）/ 删除 |
| 执行队列 | 弹窗逐条发起执行（已绑 UI 用例走 hybrid，未绑定走 ai_only）+ 逐条进度；后端审核状态机/批量校验保持 |

### 黑盒验证

- 列结构/按钮/五态 chips 面板全部就位（截图比对）；display_no 连续递增实证（A=2、B=3）；复制产物（-副本/待审核/新序号）✓；多值筛选只返回所选状态 ✓
- 回归：tsc 0 错误、vitest 354/354
