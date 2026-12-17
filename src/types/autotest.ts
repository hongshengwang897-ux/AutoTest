/**
 * AutoTest 改造 — 统一实体类型
 * 字段与后端 snake_case 一一对应，前端使用 camelCase；JSON 字段按语义声明。
 */

/** 所有新表的公共字段（迁移回溯 sourceId/sourceTable） */
export interface EntityBase {
  id: string;
  projectId: string;
  sourceId: string;
  sourceTable: string;
  createdAt: string;
  updatedAt: string;
}

export interface Project extends EntityBase {
  name: string;
  description: string;
}

// ── 共享层 ──
export interface EnvVariable extends EntityBase {
  environmentId: string;
  name: string;
  value: string;
  type: "string" | "integer" | "float" | "boolean" | "json" | "list" | "dict";
  description: string;
  isSensitive: boolean;
}

export interface GlobalHeader extends EntityBase {
  name: string;
  value: string;
  description: string;
  isEnabled: boolean;
}

export interface DbConfig extends EntityBase {
  name: string;
  dbType: "mysql" | "postgresql" | "oracle";
  host: string;
  port: number;
  username: string;
  password: string;
  database: string;
  charset: string;
  isActive: boolean;
  connectionParams: string;
}

export interface CustomFunction extends EntityBase {
  name: string;
  code: string;
  description: string;
  isActive: boolean;
}

// ── 模块树 ──
export interface ApiModule extends EntityBase {
  name: string;
  parentId: string;
  level: number;
  sortOrder: number;
  description: string;
}

export interface UiModule extends EntityBase {
  name: string;
  parentId: string;
  level: number;
  sortOrder: number;
}

/** 模块树节点（组件用） */
export interface ModuleNode {
  id: string;
  name: string;
  parentId: string;
  level: number;
  sortOrder: number;
  children: ModuleNode[];
}

// ── 接口自动化 ──
export interface InterfaceData {
  method: string;
  url: string;
  headers: Array<{ key: string; value: string; enabled?: boolean }>;
  params: Array<{ key: string; value: string; enabled?: boolean }>;
  body: unknown;
  extract: Array<{ variable: string; path: string; scope?: string }>;
  variables: Record<string, string>;
  validators: Array<Record<string, unknown>>;
  setupHooks: string[];
  teardownHooks: string[];
  fileIds: string[];
}

export interface ApiInterface extends EntityBase {
  moduleId: string;
  name: string;
  type: "http" | "sql";
  method: string;
  url: string;
  headers: string;
  params: string;
  pathParams: string;
  body: string;
  sqlMethod: string;
  sql: string;
  sqlParams: string;
  sqlSize: number;
  status: string;
  constraints: string;
  fileIds: string[];
  /** 参考实现：前后置 hook（httprunner 风格字符串数组，如 ["${setup_hook_xxx()}"]） */
  setupHooks: string[];
  teardownHooks: string[];
  /** 接口级变量（变量名 → 值），供执行时注入 */
  variables: Record<string, string>;
  /** 断言列表：AutoTest 风格 [{"eq":["status_code",200]}] 或 {check,expect,comparator} 结构 */
  validators: Array<Record<string, any>>;
  /** 提取规则：变量名 → jmespath/点路径表达式 */
  extract: Record<string, string>;
  /** 提取元信息：变量名 → { source: "response" | "request", ... } */
  extractMeta: Record<string, { source?: "response" | "request"; [k: string]: any }>;
}

export interface ApiTestcase extends EntityBase {
  groupId: string;
  name: string;
  description: string;
  priority: "P0" | "P1" | "P2" | "P3";
  config: string;
  tags: string[];
  fileIds: string[];
}

export interface ApiTestcaseStep extends EntityBase {
  testcaseId: string;
  stepOrder: number;
  name: string;
  interfaceData: InterfaceData;
  config: string;
  originInterfaceId: string;
  syncFields: string[];
  lastSyncTime: string;
}

export interface ApiInterfaceCase extends EntityBase {
  interfaceId: string;
  name: string;
  priority: "P0" | "P1" | "P2" | "P3";
  config: string;
}

export interface ApiInterfaceCaseStep extends EntityBase {
  caseId: string;
  role: "precondition" | "main";
  stepOrder: number;
  interfaceData: InterfaceData;
  config: string;
  originInterfaceId: string;
  syncFields: string[];
}

export interface ApiTaskSuite extends EntityBase {
  name: string;
  description: string;
  failFast: boolean;
  priority: string;
}

export interface ApiReport extends EntityBase {
  name: string;
  status: string;
  totalCount: number;
  passedCount: number;
  failedCount: number;
  duration: number;
  startTime: string;
  summary: string;
  testcaseId: string;
  environmentId: string;
}

// ── UI 自动化 ──
export interface UiPage extends EntityBase {
  moduleId: string;
  name: string;
  url: string;
  description: string;
}

export type LocatorType = "css" | "xpath" | "text" | "role" | "label" | "placeholder" | "test_id" | "id" | "name";

export interface UiElement extends EntityBase {
  pageId: string;
  name: string;
  locatorType: LocatorType;
  locatorValue: string;
  locatorIndex: number;
  backup1Type: LocatorType | "";
  backup1Value: string;
  backup1Index: number;
  backup2Type: LocatorType | "";
  backup2Value: string;
  backup2Index: number;
  waitTime: number;
  isIframe: boolean;
  iframeLocator: string;
  description: string;
}

export type UiStepType = 0 | 1 | 2 | 3 | 4 | 5; // 元素操作/断言/SQL/自定义变量/条件判断/Python

export interface UiPageSteps extends EntityBase {
  pageId: string;
  moduleId: string;
  name: string;
  description: string;
  runFlow: string;
  flowData: string;
  authStateId: string;
  fileIds: string[];
  status: number;
}

export interface UiPageStepDetail extends EntityBase {
  pageStepId: string;
  stepType: UiStepType;
  elementId: string;
  stepSort: number;
  opeKey: string;
  opeValue: string;
  sqlExecute: string;
  custom: string;
  conditionValue: string;
  func: string;
  description: string;
}

export interface UiTestcase extends EntityBase {
  moduleId: string;
  envConfigId: string;
  name: string;
  description: string;
  level: "P0" | "P1" | "P2" | "P3";
  status: string;
  frontCustom: string;
  frontSql: string;
  posteriorSql: string;
  parametrize: string[];
  caseFlow: string;
  fileIds: string[];
}

export interface UiCaseStepDetail extends EntityBase {
  testCaseId: string;
  pageStepId: string;
  caseSort: number;
  caseData: string;
  caseCacheData: string;
  caseCacheAss: string;
  switchStepOpenUrl: string;
  errorRetry: number;
  status: string;
  errorMessage: string;
  resultData: string;
}

export interface UiPublicData extends EntityBase {
  type: 0 | 1 | 2 | 3;
  key: string;
  value: string;
  isEnabled: boolean;
}

export interface UiEnvConfig extends EntityBase {
  name: string;
  baseUrl: string;
  isDefault: boolean;
  dbCStatus: number;
  dbRudStatus: number;
  dbType: string;
  mysqlConfig: string;
  extraConfig: string;
}

export interface UiAuthState extends EntityBase {
  envConfigId: string;
  name: string;
  stateJson: string;
  isActive: boolean;
  description: string;
}

export interface Actuator extends EntityBase {
  name: string;
  supportedBrowsers: string[];
  defaultBrowser: string;
  supportsHeaded: boolean;
  supportsHeadless: boolean;
  maxSlots: number;
  busySlots: number;
  isOpen: boolean;
  version: string;
  labels: string[];
  os: string;
  lastHeartbeat: string;
}

export interface UiExecution extends EntityBase {
  batchId: string;
  testCaseId: string;
  executor: string;
  status: number;
  triggerType: string;
  environment: string;
  stepResults: string;
  screenshots: string[];
  videoPath: string;
  tracePath: string;
  traceData: string;
  log: string;
  errorMessage: string;
  startTime: string;
  endTime: string;
  duration: number;
}

// ── AI ──
export interface LlmConfig extends EntityBase {
  name: string;
  provider: string;
  apiUrl: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
  supportsVision: boolean;
  contextLimit: number;
  requestTimeout: number;
  maxRetries: number;
  enableStreaming: boolean;
  isActive: boolean;
}

export interface AiPrompt extends EntityBase {
  name: string;
  type: string;
  content: string;
  isActive: boolean;
}

export interface ChatSession extends EntityBase {
  title: string;
  moduleKey: string;
  tokenUsed: number;
}

export interface ChatMessage extends EntityBase {
  sessionId: string;
  role: "human" | "ai" | "tool" | "system";
  content: string;
  metadata: string;
}

// ── 任务中心 ──
export type ScheduleType = "once" | "hourly" | "daily" | "weekly";
/** 任务中心四大模块：UI 自动化 / 接口任务套件 / 性能测试 / APP 自动化 */
export type TaskModule = "ui_automation" | "test_suite" | "performance" | "app";
export type ScheduledTaskStatus = "disabled" | "running";
export type TriggerType = "scheduled" | "manual" | "api";
export type ExecutionStatus = "running" | "success" | "failed";

export interface ScheduledTask extends EntityBase {
  name: string;
  description: string;
  module: TaskModule;
  executionTarget: string;
  testSuiteId: string;
  /** UI 自动化用例 id 列表 */
  uiTestcaseIds: string[];
  /** 跨场景：关联的接口测试用例 id（论文「测试计划支持跨场景编排」） */
  apiCaseIds?: string[];
  /** 跨场景：关联的性能测试场景 id */
  performanceScenarioIds?: string[];
  /** APP 自动化用例 id 列表（module=app 时为主执行目标） */
  appTestcaseIds?: string[];
  /** APP 自动化执行设备 id（module=app 时必填） */
  appDeviceId?: string;
  actuatorId: string;
  scheduleType: ScheduleType;
  onceDatetime: string;
  dailyTime: string;
  weeklyDays: number[];
  weeklyTime: string;
  hourlyMinute: number;
  retryEnabled: boolean;
  retryCount: number;
  retryInterval: number;
  autoHealEnabled: boolean;
  healCaseLimit: number;
  /** FIX-A3：任务执行绑定的环境 id（空 = 使用步骤自带环境） */
  environmentId?: string;
  status: ScheduledTaskStatus;
  lastRunAt: string;
  nextRunAt: string;
  scheduleDisplay: string;
}

export interface TaskFormData {
  name: string;
  description: string;
  module: TaskModule;
  executionTarget: string;
  scheduleType: ScheduleType;
  onceDatetime?: string;
  dailyTime?: string;
  weeklyDays?: number[];
  weeklyTime?: string;
  hourlyMinute?: number;
  retryEnabled: boolean;
  retryCount: number;
  retryInterval: number;
  autoHealEnabled?: boolean;
  healCaseLimit?: number;
  testSuiteId?: string;
  uiTestcaseIds?: string[];
  apiCaseIds?: string[];
  performanceScenarioIds?: string[];
  appTestcaseIds?: string[];
  appDeviceId?: string;
  actuatorId?: string;
}

/** 任务「计划进度」：跨 UI/接口/性能/APP 四场景按目标最新执行状态汇总 */
export interface CaseProgressItem {
  id: string;
  status: string;
  updatedAt: string;
}

export interface TaskProgress {
  total: number;
  passed: number;
  failed: number;
  pending: number;
  /** 通过率百分比；无关联目标时按 100 计 */
  passRate: number;
  uiCases: CaseProgressItem[];
  apiCases: CaseProgressItem[];
  performance: CaseProgressItem[];
  appCases: CaseProgressItem[];
}

export interface TaskExecution extends EntityBase {
  taskId: string;
  executionId: string;
  triggerType: TriggerType;
  status: ExecutionStatus;
  testStatus: string;
  batchId: string;
  suiteExecutionId: string;
  reportId: string;
  startedAt: string;
  finishedAt: string;
  duration: string;
  log: string;
  errorMessage: string;
}

// ── 测试用例管理（功能用例）──
export interface TestcaseModule extends EntityBase {
  name: string;
  parentId: string;
  level: number;
  sortOrder: number;
}

export interface TestcaseStep {
  id?: string;
  stepNumber?: number;
  description: string;
  expectedResult: string;
}

export type TestcaseType = "smoke" | "functional" | "boundary" | "exception" | "permission" | "security" | "compatibility";
export type ReviewStatus = "pending_review" | "approved" | "needs_optimization" | "optimization_pending_review" | "unavailable";

export interface FunctionalTestcase extends EntityBase {
  moduleId: string;
  name: string;
  precondition: string;
  level: "P0" | "P1" | "P2" | "P3";
  testType: TestcaseType;
  reviewStatus: ReviewStatus;
  notes: string;
  uiTestcaseId: string;
  /** 执行模式：hybrid 智能双模 / script_only 仅脚本 / ai_only 纯 AI 探索 */
  executionMode: "" | "hybrid" | "script_only" | "ai_only";
  /** FIX-TC-REWORK：展示用数字序号（项目内自增）与创建者 */
  displayNo: number;
  creator: string;
  steps: TestcaseStep[];
}

export interface TestSuite extends EntityBase {
  name: string;
  description: string;
  maxConcurrentTasks: number;
  caseIds: string[];
}

// ── 提示词模板库 ──
export interface PromptTemplate {
  id?: string;
  name: string;
  type: string;
  description: string;
  content: string;
}

// ── APP 自动化（移动端）──

/** APP 步骤动作（与后端 APP_ACTIONS 保持一致） */
export type AppAction =
  | "launch_app" | "click" | "input" | "swipe" | "back"
  | "wait" | "assert" | "screenshot" | "close_app";

/** APP 定位策略（与后端 LOCATOR_STRATEGIES 保持一致） */
export type AppLocatorStrategy =
  | "accessibility id" | "id" | "xpath" | "class name"
  | "android uiautomator" | "ios predicate string" | "ios class chain";

export interface AppDevice extends EntityBase {
  name: string;
  udid: string;
  platform: "Android" | "iOS";
  deviceName: string;
  osVersion: string;
  deviceType: "emulator" | "real";
  screenWidth: number;
  screenHeight: number;
  appiumPort: number;
  appiumServer: string;
  isOnline: boolean;
  lastSeen: string;
  remark: string;
}

export interface AppInfo extends EntityBase {
  name: string;
  packageName: string;
  platform: "Android" | "iOS";
  version: string;
  appPath: string;
  activityName: string;
  isActive: boolean;
  remark: string;
}

export interface AppModule extends EntityBase {
  appId: string;
  name: string;
  parentId: string;
  level: number;
  sortOrder: number;
}

export interface AppCaseStep {
  id?: string;
  order: number;
  action: AppAction;
  locatorStrategy: AppLocatorStrategy;
  locatorValue: string;
  text: string;
  timeout: number;
  description: string;
  expectedResult: string;
}

export interface AppTestcase extends EntityBase {
  moduleId: string;
  appId: string;
  name: string;
  description: string;
  level: "P0" | "P1" | "P2" | "P3";
  status: string;
  precondition: string;
  expectedResult: string;
  tags: string[];
  steps: AppCaseStep[];
}

export interface AppStepResult {
  stepId: string;
  order: number;
  action: string;
  status: "success" | "failed" | "error" | "skipped";
  message: string;
  duration: number;
  screenshot?: string;
}

export interface AppExecution extends EntityBase {
  batchId: string;
  testcaseId: string;
  deviceId: string;
  appId: string;
  executor: string;
  status: "pending" | "success" | "failed";
  triggerType: string;
  stepResults: AppStepResult[];
  screenshots: string[];
  log: string;
  errorMessage: string;
  startTime: string;
  endTime: string;
  duration: number;
}
