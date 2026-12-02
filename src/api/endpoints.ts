/**
 * API 路由常量 — 统一管理所有后端端点
 */
const BASE = "/api";

export const API = {
  // Projects / 项目作用域（WHartTest 改造）
  projects: `${BASE}/projects`,
  project: (id: string) => `${BASE}/projects/${id}`,

  // WHartTest 改造 — 接口自动化 / UI 自动化 / AI
  wharttest: {
    api: {
      modules: `${BASE}/wharttest/api/modules`,
      module: (id: string) => `${BASE}/wharttest/api/modules/${id}`,
      interfaces: `${BASE}/wharttest/api/interfaces`,
      interface: (id: string) => `${BASE}/wharttest/api/interfaces/${id}`,
      interfaceImport: `${BASE}/wharttest/api/interfaces/import`,
      interfaceExport: `${BASE}/wharttest/api/interfaces/export`,
      interfaceRun: (id: string) => `${BASE}/wharttest/api/interfaces/${id}/run`,
      globalHeaders: `${BASE}/wharttest/api/global-headers`,
      envVariables: `${BASE}/wharttest/api/env-variables`,
      dbConfigs: `${BASE}/wharttest/api/db-configs`,
      functions: `${BASE}/wharttest/api/functions`,
      tags: `${BASE}/wharttest/api/tags`,
      caseGroups: `${BASE}/wharttest/api/case-groups`,
      sync: `${BASE}/wharttest/api/sync`,
      testcases: `${BASE}/wharttest/api/testcases`,
      testcase: (id: string) => `${BASE}/wharttest/api/testcases/${id}`,
      steps: `${BASE}/wharttest/api/steps`,
      interfaceStep: (id: string) => `${BASE}/wharttest/api/interface-steps/${id}`,
      interfaceCases: `${BASE}/wharttest/api/interface-cases`,
      taskSuites: `${BASE}/wharttest/api/task-suites`,
      reports: `${BASE}/wharttest/api/reports`,
    },
    ui: {
      modules: `${BASE}/wharttest/ui/modules`,
      module: (id: string) => `${BASE}/wharttest/ui/modules/${id}`,
      pages: `${BASE}/wharttest/ui/pages`,
      elements: `${BASE}/wharttest/ui/elements`,
      elementsBatchDelete: `${BASE}/wharttest/ui/elements/batch-delete`,
      pageSteps: `${BASE}/wharttest/ui/page-steps`,
      pageStepDetails: `${BASE}/wharttest/ui/page-step-details`,
      testcases: `${BASE}/wharttest/ui/testcases`,
      testcase: (id: string) => `${BASE}/wharttest/ui/testcases/${id}`,
      testcaseRun: (id: string) => `${BASE}/wharttest/ui/testcases/${id}/run`,
      batchRun: `${BASE}/wharttest/ui/batch-run`,
      executions: `${BASE}/wharttest/ui/executions`,
      execution: (id: string) => `${BASE}/wharttest/ui/executions/${id}`,
      trace: (id: string) => `${BASE}/wharttest/ui/executions/${id}/trace`,
      actuators: `${BASE}/wharttest/ui/actuators`,
      actuatorHeartbeat: (id: string) => `${BASE}/wharttest/ui/actuators/${id}/heartbeat`,
      publicData: `${BASE}/wharttest/ui/public-data`,
      envConfigs: `${BASE}/wharttest/ui/env-configs`,
      authStates: `${BASE}/wharttest/ui/auth-states`,
      batchExecutions: `${BASE}/wharttest/ui/batch-executions`,
    },
  },
  ai: {
    configs: `${BASE}/ai/configs`,
    config: (id: string) => `${BASE}/ai/configs/${id}`,
    prompts: `${BASE}/ai/prompts`,
    prompt: (id: string) => `${BASE}/ai/prompts/${id}`,
    sessions: `${BASE}/ai/sessions`,
    session: (id: string) => `${BASE}/ai/sessions/${id}`,
    sessionMessages: (id: string) => `${BASE}/ai/sessions/${id}/messages`,
    chat: `${BASE}/ai/chat`,
    generateApiCase: `${BASE}/ai/generate/api-case`,
    generateUiCase: `${BASE}/ai/generate/ui-case`,
  },

  // Dashboard
  stats: `${BASE}/stats`,

  // Cases / 用例
  cases: `${BASE}/cases`,
  case: (id: string) => `${BASE}/cases/${id}`,
  caseExecute: (id: string) => `${BASE}/cases/${id}/execute`,
  caseExecuteLocal: (id: string) => `${BASE}/cases/${id}/execute-local`,
  caseCancel: (id: string) => `${BASE}/cases/${id}/cancel`,
  caseBatchNotify: `${BASE}/cases/batch-notify`,

  // Executions / 执行
  executions: `${BASE}/executions`,
  execution: (id: string) => `${BASE}/executions/${id}`,
  executionLogs: (id: string) => `${BASE}/executions/${id}/logs`,
  executionLocalResult: (id: string) => `${BASE}/executions/${id}/local-result`,

  // Reports / 报告
  reports: `${BASE}/reports`,
  report: (id: string) => `${BASE}/reports/${id}`,

  // Elements / 元素库
  elements: `${BASE}/elements`,
  element: (id: string) => `${BASE}/elements/${id}`,
  elementsBatch: `${BASE}/elements/batch`,

  // Auto-detect / 自动识别
  autoDetect: {
    open: `${BASE}/auto-detect/open`,
    scan: (id: string) => `${BASE}/auto-detect/scan/${id}`,
    status: (id: string) => `${BASE}/auto-detect/status/${id}`,
    elements: (id: string) => `${BASE}/auto-detect/elements/${id}`,
    close: (id: string) => `${BASE}/auto-detect/close/${id}`,
  },

  // Recorder / 录制
  recorder: {
    visit: `${BASE}/recorder/visit`,
    start: (id: string) => `${BASE}/recorder/start/${id}`,
    pause: (id: string) => `${BASE}/recorder/pause/${id}`,
    resume: (id: string) => `${BASE}/recorder/resume/${id}`,
    events: (id: string) => `${BASE}/recorder/events/${id}`,
    snapshot: (id: string) => `${BASE}/recorder/snapshot/${id}`,
    inspect: (id: string) => `${BASE}/recorder/inspect/${id}`,
    action: (id: string) => `${BASE}/recorder/action/${id}`,
    browseAction: (id: string) => `${BASE}/recorder/browse-action/${id}`,
    stop: (id: string) => `${BASE}/recorder/stop/${id}`,
    close: (id: string) => `${BASE}/recorder/close/${id}`,
  },

  // 登录态（storageState）
  authStates: {
    list: `${BASE}/auth-states`,
    save: (sessionId: string) => `${BASE}/auth-states/save/${sessionId}`,
    current: (sessionId: string) => `${BASE}/auth-states/current/${sessionId}`,
    state: (host: string) => `${BASE}/auth-states/state/${encodeURIComponent(host)}`,
    delete: (host: string) => `${BASE}/auth-states/${encodeURIComponent(host)}`,
  },

  // Environments / 环境
  environments: `${BASE}/environments`,
  environment: (id: string) => `${BASE}/environments/${id}`,
  environmentsImportPostman: `${BASE}/environments/import/postman`,

  // Schedules / 定时调度
  schedules: `${BASE}/schedules`,
  schedule: (id: string) => `${BASE}/schedules/${id}`,
  scheduleToggle: (id: string) => `${BASE}/schedules/${id}/toggle`,
  scheduleRun: (id: string) => `${BASE}/schedules/${id}/run`,

  // Alerts / 告警
  alerts: `${BASE}/alerts`,
  alert: (id: string) => `${BASE}/alerts/${id}`,
  alertTest: (id: string) => `${BASE}/alerts/${id}/test`,

  // Settings / 系统设置
  settings: `${BASE}/settings`,
  settingsExport: `${BASE}/settings/export`,
  settingsImport: `${BASE}/settings/import`,
  modules: `${BASE}/modules`,
  module: (id: string) => `${BASE}/modules/${id}`,

  // API Testing / 接口测试
  apiTests: {
    cases: `${BASE}/api-tests/cases`,
    case: (id: string) => `${BASE}/api-tests/cases/${id}`,
    run: `${BASE}/api-tests/run`,
    executions: `${BASE}/api-tests/executions`,
    execution: (id: string) => `${BASE}/api-tests/executions/${id}`,
    importPostman: `${BASE}/api-tests/import/postman`,
    collections: `${BASE}/api-tests/collections`,
    collectionRun: `${BASE}/api-tests/collections/run`,
    collectionRuns: `${BASE}/api-tests/collection-runs`,
    collectionRunDetail: (id: string) => `${BASE}/api-tests/collection-runs/${id}`,
    collectionRunAllure: (id: string) => `${BASE}/api-tests/collection-runs/${id}/allure-report`,
  },

  performanceTests: {
    proxyPoolStatus: `${BASE}/performance-tests/proxy-pool/status`,
    scenarios: `${BASE}/performance-tests/scenarios`,
    scenario: (id: string) => `${BASE}/performance-tests/scenarios/${id}`,
    runScenario: (id: string) => `${BASE}/performance-tests/scenarios/${id}/run`,
    runs: `${BASE}/performance-tests/runs`,
    run: (id: string) => `${BASE}/performance-tests/runs/${id}`,
    progress: (id: string) => `${BASE}/performance-tests/runs/${id}/progress`,
    cancel: (id: string) => `${BASE}/performance-tests/runs/${id}/cancel`,
  },
} as const;
