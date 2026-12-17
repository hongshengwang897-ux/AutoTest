/**
 * API 路由常量 — 统一管理所有后端端点
 */
const BASE = "/api";

export const API = {
  // Projects / 项目作用域（AutoTest 改造）
  projects: `${BASE}/projects`,
  project: (id: string) => `${BASE}/projects/${id}`,

  // AutoTest 改造 — 接口自动化 / UI 自动化 / AI
  autotest: {
    api: {
      modules: `${BASE}/autotest/api/modules`,
      module: (id: string) => `${BASE}/autotest/api/modules/${id}`,
      interfaces: `${BASE}/autotest/api/interfaces`,
      interface: (id: string) => `${BASE}/autotest/api/interfaces/${id}`,
      interfaceImport: `${BASE}/autotest/api/interfaces/import`,
      interfaceExport: `${BASE}/autotest/api/interfaces/export`,
      interfaceRun: (id: string) => `${BASE}/autotest/api/interfaces/${id}/run`,
      globalHeaders: `${BASE}/autotest/api/global-headers`,
      envVariables: `${BASE}/autotest/api/env-variables`,
      dbConfigs: `${BASE}/autotest/api/db-configs`,
      functions: `${BASE}/autotest/api/functions`,
      tags: `${BASE}/autotest/api/tags`,
      caseGroups: `${BASE}/autotest/api/case-groups`,
      sync: `${BASE}/autotest/api/sync`,
      explorePreview: `${BASE}/autotest/api/explore/preview`,
      exploreApply: `${BASE}/autotest/api/explore/apply`,
      testcases: `${BASE}/autotest/api/testcases`,
      testcase: (id: string) => `${BASE}/autotest/api/testcases/${id}`,
      steps: `${BASE}/autotest/api/steps`,
      interfaceStep: (id: string) => `${BASE}/autotest/api/interface-steps/${id}`,
      interfaceCases: `${BASE}/autotest/api/interface-cases`,
      taskSuites: `${BASE}/autotest/api/task-suites`,
      reports: `${BASE}/autotest/api/reports`,
    },
    ui: {
      modules: `${BASE}/autotest/ui/modules`,
      module: (id: string) => `${BASE}/autotest/ui/modules/${id}`,
      pages: `${BASE}/autotest/ui/pages`,
      elements: `${BASE}/autotest/ui/elements`,
      elementsBatchDelete: `${BASE}/autotest/ui/elements/batch-delete`,
      pageSteps: `${BASE}/autotest/ui/page-steps`,
      pageStepDetails: `${BASE}/autotest/ui/page-step-details`,
      testcases: `${BASE}/autotest/ui/testcases`,
      testcase: (id: string) => `${BASE}/autotest/ui/testcases/${id}`,
      testcaseRun: (id: string) => `${BASE}/autotest/ui/testcases/${id}/run`,
      batchRun: `${BASE}/autotest/ui/batch-run`,
      executions: `${BASE}/autotest/ui/executions`,
      execution: (id: string) => `${BASE}/autotest/ui/executions/${id}`,
      trace: (id: string) => `${BASE}/autotest/ui/executions/${id}/trace`,
      actuators: `${BASE}/autotest/ui/actuators`,
      actuatorHeartbeat: (id: string) => `${BASE}/autotest/ui/actuators/${id}/heartbeat`,
      publicData: `${BASE}/autotest/ui/public-data`,
      envConfigs: `${BASE}/autotest/ui/env-configs`,
      authStates: `${BASE}/autotest/ui/auth-states`,
      batchExecutions: `${BASE}/autotest/ui/batch-executions`,
      explorePreview: `${BASE}/autotest/ui/explore/preview`,
      exploreApply: `${BASE}/autotest/ui/explore/apply`,
    },
    app: {
      devices: `${BASE}/autotest/app/devices`,
      device: (id: string) => `${BASE}/autotest/app/devices/${id}`,
      apps: `${BASE}/autotest/app/apps`,
      app: (id: string) => `${BASE}/autotest/app/apps/${id}`,
      modules: `${BASE}/autotest/app/modules`,
      module: (id: string) => `${BASE}/autotest/app/modules/${id}`,
      testcases: `${BASE}/autotest/app/testcases`,
      testcase: (id: string) => `${BASE}/autotest/app/testcases/${id}`,
      testcaseRun: (id: string) => `${BASE}/autotest/app/testcases/${id}/run`,
      batchRun: `${BASE}/autotest/app/batch-run`,
      executions: `${BASE}/autotest/app/executions`,
      execution: (id: string) => `${BASE}/autotest/app/executions/${id}`,
      explorePreview: `${BASE}/autotest/app/explore/preview`,
      exploreApply: `${BASE}/autotest/app/explore/apply`,
    },
  },
  ai: {
    configs: `${BASE}/ai/configs`,
    config: (id: string) => `${BASE}/ai/configs/${id}`,
    configTest: (id: string) => `${BASE}/ai/configs/${id}/test`,
    promptTemplates: `${BASE}/ai/prompt-templates`,
    prompts: `${BASE}/ai/prompts`,
    prompt: (id: string) => `${BASE}/ai/prompts/${id}`,
    sessions: `${BASE}/ai/sessions`,
    session: (id: string) => `${BASE}/ai/sessions/${id}`,
    sessionsBatchDelete: `${BASE}/ai/sessions/batch-delete`,
    sessionMessages: (id: string) => `${BASE}/ai/sessions/${id}/messages`,
    chat: `${BASE}/ai/chat`,
    chatStream: `${BASE}/ai/chat/stream`,
    tokenUsage: `${BASE}/ai/token-usage`,
    generateApiCase: `${BASE}/ai/generate/api-case`,
  generateApiCasesBatch: `${BASE}/ai/generate/api-cases-batch`,
    generateUiCase: `${BASE}/ai/generate/ui-case`,
    generateTestcase: `${BASE}/ai/generate/testcase`,
    generateFromRequirement: `${BASE}/ai/generate/from-requirement`,
    generateUiCasesFromFunctional: `${BASE}/ai/generate/ui-cases-from-functional`,
  },

  // Task Center / 任务中心
  taskCenter: {
    scheduledTasks: `${BASE}/task-center/scheduled-tasks`,
    scheduledTask: (id: string) => `${BASE}/task-center/scheduled-tasks/${id}`,
    enable: (id: string) => `${BASE}/task-center/scheduled-tasks/${id}/enable`,
    disable: (id: string) => `${BASE}/task-center/scheduled-tasks/${id}/disable`,
    runNow: (id: string) => `${BASE}/task-center/scheduled-tasks/${id}/run-now`,
    executions: (id: string) => `${BASE}/task-center/scheduled-tasks/${id}/executions`,
    executionLog: (id: string) => `${BASE}/task-center/task-executions/${id}/log`,
    execution: (id: string) => `${BASE}/task-center/task-executions/${id}`,
    progress: (id: string) => `${BASE}/task-center/scheduled-tasks/${id}/progress`,
  },

  // Testcase Center / 测试用例管理
  testcaseCenter: {
    modules: `${BASE}/testcase-center/modules`,
    module: (id: string) => `${BASE}/testcase-center/modules/${id}`,
    testcases: `${BASE}/testcase-center/testcases`,
    testcase: (id: string) => `${BASE}/testcase-center/testcases/${id}`,
    duplicate: (id: string) => `${BASE}/testcase-center/testcases/${id}/duplicate`,
    review: (id: string) => `${BASE}/testcase-center/testcases/${id}/review`,
    execute: (id: string) => `${BASE}/testcase-center/testcases/${id}/execute`,
    batchDelete: `${BASE}/testcase-center/testcases/batch-delete`,
    batchUpdate: `${BASE}/testcase-center/testcases/batch-update`,
    batchMove: `${BASE}/testcase-center/testcases/batch-move`,
    batchCreate: `${BASE}/testcase-center/testcases/batch-create`,
    exportExcel: `${BASE}/testcase-center/testcases/export-excel`,
    importExcel: `${BASE}/testcase-center/testcases/import-excel`,
    suites: `${BASE}/testcase-center/suites`,
    suite: (id: string) => `${BASE}/testcase-center/suites/${id}`,
  },

  // P3 / 需求评审
  requirementReview: {
    documents: `${BASE}/requirement-review/documents`,
    document: (id: string) => `${BASE}/requirement-review/documents/${id}`,
    split: (id: string) => `${BASE}/requirement-review/documents/${id}/split`,
    review: (id: string) => `${BASE}/requirement-review/documents/${id}/review`,
    report: (id: string) => `${BASE}/requirement-review/reports/${id}`,
    resolveIssue: (id: string) => `${BASE}/requirement-review/issues/${id}/resolve`,
  },

  // P3 / 知识库 RAG
  knowledge: {
    bases: `${BASE}/knowledge/bases`,
    base: (id: string) => `${BASE}/knowledge/bases/${id}`,
    documents: (kbId: string) => `${BASE}/knowledge/bases/${kbId}/documents`,
    documentsUpload: (kbId: string) => `${BASE}/knowledge/bases/${kbId}/documents/upload`,
    document: (id: string) => `${BASE}/knowledge/documents/${id}`,
    rechunk: (id: string) => `${BASE}/knowledge/documents/${id}/rechunk`,
    search: `${BASE}/knowledge/search`,
    queryLogs: `${BASE}/knowledge/query-logs`,
  },

  // P3 / MCP 集成
  mcp: {
    configs: `${BASE}/mcp/configs`,
    config: (id: string) => `${BASE}/mcp/configs/${id}`,
    sync: (id: string) => `${BASE}/mcp/configs/${id}/sync`,
    tools: (id: string) => `${BASE}/mcp/configs/${id}/tools`,
    call: (id: string, toolName: string) => `${BASE}/mcp/configs/${id}/tools/${encodeURIComponent(toolName)}/call`,
    requests: `${BASE}/mcp/requests`,
    resolve: (id: string) => `${BASE}/mcp/requests/${id}/resolve`,
  },

  // P3 / Skill 沙箱
  skills: {
    root: `${BASE}/skills`,
    skill: (id: string) => `${BASE}/skills/${id}`,
    execute: (id: string) => `${BASE}/skills/${id}/execute`,
    execution: (id: string) => `${BASE}/skills/executions/${id}`,
    executions: (id: string) => `${BASE}/skills/${id}/executions`,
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
