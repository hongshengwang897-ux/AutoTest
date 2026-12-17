/**
 * AutoTest 改造 — 接口自动化 / UI 自动化 / AI 服务层骨架
 * 各实体遵循统一 CRUD 契约；后续 SP2/SP3/SP4 在此扩具体行为。
 */
import { get, post, put, del } from "../client";
import { API } from "../endpoints";
import type {
  ApiModule, UiModule, ApiInterface, ApiTestcase, ApiTestcaseStep, ApiInterfaceCase,
  ApiTaskSuite, ApiReport, UiPage, UiElement, UiPageSteps, UiTestcase,
  UiExecution, Actuator, UiPublicData, UiEnvConfig, UiAuthState,
  LlmConfig, AiPrompt, ChatSession, GlobalHeader, EnvVariable, DbConfig, CustomFunction,
  ScheduledTask, TaskFormData, TaskExecution, TaskProgress,
  TestcaseModule, TestcaseStep, FunctionalTestcase, TestSuite, ReviewStatus, PromptTemplate,
  AppDevice, AppInfo, AppModule, AppTestcase, AppExecution,
} from "@/types/autotest";

/** 测试用例保存载荷（表单字段为宽松 string，后端做合法值兜底） */
type TestcasePayload = {
  moduleId?: string; name?: string; precondition?: string; level?: string;
  testType?: string; reviewStatus?: string; notes?: string; uiTestcaseId?: string;
  steps?: TestcaseStep[];
};

export type EntityKind = keyof typeof ENTITY_ENDPOINTS;

/** 实体 → 端点映射（列表/详情） */
export const ENTITY_ENDPOINTS = {
  apiModules: API.autotest.api.modules,
  apiInterfaces: API.autotest.api.interfaces,
  apiGlobalHeaders: API.autotest.api.globalHeaders,
  apiEnvVariables: API.autotest.api.envVariables,
  apiDbConfigs: API.autotest.api.dbConfigs,
  apiFunctions: API.autotest.api.functions,
  apiTags: API.autotest.api.tags,
  apiCaseGroups: `${API.autotest.api.caseGroups}`,
  apiTestcases: API.autotest.api.testcases,
  apiInterfaceCases: API.autotest.api.interfaceCases,
  apiTaskSuites: API.autotest.api.taskSuites,
  apiReports: API.autotest.api.reports,
  uiModules: API.autotest.ui.modules,
  uiPages: API.autotest.ui.pages,
  uiElements: API.autotest.ui.elements,
  uiPageSteps: API.autotest.ui.pageSteps,
  uiPageStepDetails: API.autotest.ui.pageStepDetails,
  uiTestcases: API.autotest.ui.testcases,
  uiCaseStepDetails: `${API.autotest.ui.testcases}-case-steps`,
  uiExecutions: API.autotest.ui.executions,
  uiActuators: API.autotest.ui.actuators,
  uiPublicData: API.autotest.ui.publicData,
  uiEnvConfigs: API.autotest.ui.envConfigs,
  uiAuthStates: API.autotest.ui.authStates,
  uiBatchExecutions: API.autotest.ui.batchExecutions,
  aiConfigs: API.ai.configs,
  aiPrompts: API.ai.prompts,
  aiSessions: API.ai.sessions,
} as const;

/** 泛型实体服务：list/create/update/remove */
export function entityService<T extends { id: string }, K extends EntityKind>(kind: K) {
  const base = ENTITY_ENDPOINTS[kind];
  return {
    list(params?: Record<string, string | number | undefined>) {
      return get<{ items: T[]; total: number }>(base, { params });
    },
    get(id: string, projectIdOrParams: string | (Record<string, string | number | undefined> & { projectId?: string })) {
      const params = typeof projectIdOrParams === "string" ? { projectId: projectIdOrParams } : projectIdOrParams;
      return get<T>(`${base}/${id}`, { params });
    },
    create(data: Partial<T>) {
      return post<T>(base, data);
    },
    update(id: string, data: Partial<T>, projectId: string) {
      return put<T>(`${base}/${id}`, { ...data, projectId });
    },
    remove(id: string, projectId: string) {
      return del(`${base}/${id}`, { params: { projectId } });
    },
  };
}

export const autotestService = {
  apiModules: entityService<ApiModule, "apiModules">("apiModules"),
  apiInterfaces: entityService<ApiInterface, "apiInterfaces">("apiInterfaces"),
  apiGlobalHeaders: entityService<GlobalHeader, "apiGlobalHeaders">("apiGlobalHeaders"),
  apiEnvVariables: entityService<EnvVariable, "apiEnvVariables">("apiEnvVariables"),
  apiDbConfigs: entityService<DbConfig, "apiDbConfigs">("apiDbConfigs"),
  apiFunctions: entityService<CustomFunction, "apiFunctions">("apiFunctions"),
  apiTags: entityService<any, "apiTags">("apiTags"),
  apiCaseGroups: entityService<any, "apiCaseGroups">("apiCaseGroups"),
  apiTestcaseSteps: {
    list(params?: Record<string, string | number | undefined>) {
      return get<{ items: ApiTestcaseStep[]; total: number }>(API.autotest.api.steps, { params });
    },
  },
  syncApiStep(payload: { projectId: string; stepId: string; interfaceId: string; fields: string[] }) {
    return post<ApiTestcaseStep>(API.autotest.api.sync, payload);
  },
  /** AI 智能探索：预览探索计划（LLM 设计，不落库）；skillId 可选——选中的 Skill 指令将注入探索提示词 */
  explorePreview(payload: { projectId: string; docContent?: string; docUrl?: string; goal?: string; caseCount?: number; useExisting?: boolean; skillId?: string }) {
    return post<any>(API.autotest.api.explorePreview, payload);
  },
  /** AI 智能探索：落地探索计划（可选导入接口定义/自动建模块，创建场景用例与步骤） */
  exploreApply(payload: { projectId: string; plan: any; docContent?: string; docUrl?: string; importInterfaces?: boolean; createEnvironments?: boolean }) {
    return post<any>(API.autotest.api.exploreApply, payload);
  },
  apiTestcases: entityService<ApiTestcase, "apiTestcases">("apiTestcases"),
  apiInterfaceCases: entityService<ApiInterfaceCase, "apiInterfaceCases">("apiInterfaceCases"),
  apiTaskSuites: entityService<ApiTaskSuite, "apiTaskSuites">("apiTaskSuites"),
  /** 从任务套件移除一条用例关联（按关联行 id，项目隔离） */
  removeApiSuiteCase(suiteId: string, rowId: string, projectId: string) {
    return del<{ ok: boolean }>(`${API.autotest.api.taskSuites}/${suiteId}/cases/${rowId}`, { params: { projectId } });
  },
  apiReports: entityService<ApiReport, "apiReports">("apiReports"),
  uiModules: entityService<UiModule, "uiModules">("uiModules"),
  uiPages: entityService<UiPage, "uiPages">("uiPages"),
  uiElements: entityService<UiElement, "uiElements">("uiElements"),
  /** 元素批量删除（跳过被页面步骤引用的元素） */
  batchDeleteUiElements(projectId: string, ids: string[]) {
    return post<{ ok: boolean; deleted: number; deleted_ids: string[]; skipped: number; skipped_ids: string[] }>(
      API.autotest.ui.elementsBatchDelete, { projectId, ids }
    );
  },
  uiPageSteps: entityService<UiPageSteps, "uiPageSteps">("uiPageSteps"),
  uiPageStepDetails: entityService<any, "uiPageStepDetails">("uiPageStepDetails"),
  uiTestcases: entityService<UiTestcase, "uiTestcases">("uiTestcases"),
  uiCaseStepDetails: entityService<any, "uiCaseStepDetails">("uiCaseStepDetails"),
  uiExecutions: entityService<UiExecution, "uiExecutions">("uiExecutions"),
  uiActuators: entityService<Actuator, "uiActuators">("uiActuators"),
  uiPublicData: entityService<UiPublicData, "uiPublicData">("uiPublicData"),
  uiEnvConfigs: entityService<UiEnvConfig, "uiEnvConfigs">("uiEnvConfigs"),
  uiAuthStates: entityService<UiAuthState, "uiAuthStates">("uiAuthStates"),
  uiBatchExecutions: entityService<any, "uiBatchExecutions">("uiBatchExecutions"),
  aiConfigs: entityService<LlmConfig, "aiConfigs">("aiConfigs"),
  aiPrompts: entityService<AiPrompt, "aiPrompts">("aiPrompts"),
  /** 内置提示词模板库（只读） */
  promptTemplates: {
    list() {
      return get<{ items: Array<PromptTemplate & { id: string }>; total: number }>(API.ai.promptTemplates);
    },
  },
  aiSessions: entityService<ChatSession, "aiSessions">("aiSessions"),

  /** 接口调试（发送请求，返回状态码/耗时/响应/断言结果） */
  runInterface(id: string, projectId: string, payload: {
    environmentId?: string;
    method?: string;
    url?: string;
    headers?: Array<{ key: string; value: string; enabled?: boolean }>;
    params?: Array<{ key: string; value: string; enabled?: boolean }>;
    pathParams?: Array<{ key: string; value: string; enabled?: boolean }>;
    body?: { type: string; content: any };
    validators?: Array<Record<string, any>>;
    variables?: Record<string, string>;
    setupHooks?: string[];
    teardownHooks?: string[];
    extract?: Record<string, string>;
    extractMeta?: Record<string, { source?: "response" | "request"; [k: string]: any }>;
  }) {
    return post<{
      status_code: number | null;
      elapsed: number;
      response: { content: string; content_size: number; headers: Record<string, string> };
      request: { method: string; url: string; headers: Record<string, string>; body: string };
      validation_results: any[];
      extracted_variables: Record<string, string>;
      error_message: string;
      status: string;
    }>(API.autotest.api.interfaceRun(id), { projectId, ...payload });
  },

  /** 接口文档导入（文本内容，AutoTest 契约） */  importApiDocument(payload: {
    projectId: string;
    sourceType: string;
    content?: string;
    sourceUrl?: string;
    stripBaseUrl?: boolean;
    createEnvironments?: boolean;
  }) {
    return post<{
      format: string;
      created_count: number;
      updated_count: number;
      imported_count: number;
      skipped_count: number;
      module_count: number;
      imported_ids: string[];
      created_environments: Array<{ id: string; name: string; base_url: string }>;
    }>(API.autotest.api.interfaceImport, {
      projectId: payload.projectId,
      source_type: payload.sourceType,
      content: payload.content,
      source_url: payload.sourceUrl,
      strip_base_url: payload.stripBaseUrl !== false,
      create_environments: !!payload.createEnvironments,
    });
  },

  /** 接口文档导出（返回 blob 与文件名） */
  async exportApiDocument(projectId: string, format: string) {
    const res = await fetch(`${API.autotest.api.interfaceExport}?projectId=${encodeURIComponent(projectId)}&export_format=${encodeURIComponent(format)}`);
    if (!res.ok) {
      let error = `HTTP ${res.status}`;
      try {
        const body = await res.json();
        error = body?.error || error;
      } catch { /* 非 JSON 错误体 */ }
      return { ok: false as const, blob: null, filename: "", error };
    }
    const disposition = res.headers.get("Content-Disposition") || "";
    const match = disposition.match(/filename\*=UTF-8''([^;]+)/i) || disposition.match(/filename="?([^";]+)"?/i);
    const filename = match ? decodeURIComponent(match[1]) : "openapi.json";
    return { ok: true as const, blob: await res.blob(), filename, error: "" };
  },

  /** AI 会话（非流式，SP4） */
  aiChat(sessionId: string, content: string) {
    return post<{ content: string; tokensUsed: number }>(API.ai.chat, { sessionId, content });
  },
  aiSessionMessages(sessionId: string) {
    return get<{ items: Array<{ id: string; role: string; content: string; createdAt: string }> }>(API.ai.sessionMessages(sessionId));
  },
  /**
   * AI 会话（SSE 流式）。用 fetch POST 读流（EventSource 不支持 POST）。
   * onDelta 收到增量文本；resolve 返回完整结果；失败时 reject。
   */
  aiChatStream(sessionId: string, content: string, onDelta: (text: string) => void, signal?: AbortSignal): Promise<{ content: string; tokensUsed: number; messageId: string }> {
    let currentEvent = "message";
    return new Promise((resolve, reject) => {
      fetch(API.ai.chatStream, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, content }),
        signal,
      }).then(async (response) => {
        if (!response.ok || !response.body) {
          let error = `HTTP ${response.status}`;
          try { const body = await response.json(); error = body?.error || error; } catch { /* 非 JSON */ }
          reject(new Error(error));
          return;
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let finalContent = "";
        let tokensUsed = 0;
        let messageId = "";
        const handleEvent = (event: string, data: any) => {
          if (event === "delta" && typeof data?.text === "string") onDelta(data.text);
          else if (event === "done") {
            finalContent = String(data?.content || "");
            tokensUsed = Number(data?.tokensUsed) || 0;
            messageId = String(data?.messageId || "");
          } else if (event === "error") {
            reject(new Error(String(data?.error || "对话失败")));
          }
        };
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let sep: number;
          while ((sep = buffer.indexOf("\n")) >= 0) {
            const line = buffer.slice(0, sep).trim();
            buffer = buffer.slice(sep + 1);
            if (line.startsWith("event:")) {
              // 事件名与 data 行成对出现，暂存事件名
              currentEvent = line.slice(6).trim();
            } else if (line.startsWith("data:")) {
              try { handleEvent(currentEvent, JSON.parse(line.slice(5).trim())); } catch { /* 忽略 */ }
              currentEvent = "message";
            }
          }
        }
        resolve({ content: finalContent, tokensUsed, messageId });
      }).catch((err) => reject(err instanceof Error ? err : new Error(String(err))));
    });
  },
  /** Token 用量统计（近 N 天） */
  aiTokenUsage(projectId: string, days = 7) {
    return get<{
      totals: { input: number; output: number; total: number; requests: number };
      byDay: Record<string, { input: number; output: number; total: number }>;
      byModule: Record<string, number>;
    }>(API.ai.tokenUsage, { params: { projectId, days } });
  },
  /** 会话批量删除 */
  aiSessionsBatchDelete(ids: string[], projectId: string) {
    return post<{ ok: boolean; deleted: number }>(API.ai.sessionsBatchDelete, { ids, projectId });
  },
  /** AI 生成接口用例（含试跑修复，SP4） */
  generateApiCase(payload: { projectId: string; interfaceId: string; environmentId?: string; userHint?: string }) {
    return post<{ caseId: string; attempts: number; finalStatus: string; reportId?: string }>(API.ai.generateApiCase, payload);
  },
  /** AI 批量生成接口测试用例（对齐 WHartTest：生成范围/登录前置/业务描述）——FIX-C5: 默认超时 120s */
  generateApiCasesBatch(payload: {
    projectId: string; interfaceIds: string[]; scopes: Array<"basic" | "params">;
    loginInterfaceId?: string; businessDescription?: string;
  }, options?: { timeout?: number }) {
    return post<{ ok: boolean; created: number; cases: Array<{ id: string; name: string; interfaceName: string }>; failures: Array<{ interfaceName: string; error: string }>; tokensUsed: number }>(
      API.ai.generateApiCasesBatch, payload, { timeout: 120000, ...options },
    );
  },
  /** AI 生成 UI 用例（SP4）——FIX-C5: LLM 生成较慢，默认超时放宽到 120s，可通过 options.timeout 覆盖 */
  generateUiCase(payload: { projectId: string; pageId: string; userHint?: string }, options?: { timeout?: number }) {
    return post<{ caseId: string; pageStepId: string }>(API.ai.generateUiCase, payload, { timeout: 120000, ...options });
  },
  /** AI 生成功能测试用例（草稿预览，preview=true 不入库） */
  generateTestcaseDrafts(payload: {
    projectId: string; requirement: string; moduleId?: string;
    testType?: string; level?: string; count?: number; userHint?: string;
  }) {
    return post<{
      ok: boolean; preview: boolean; count: number; tokensUsed?: number;
      testcases: Array<{
        name: string; precondition: string; level: string; testType: string; notes: string;
        steps: Array<{ description: string; expectedResult: string }>;
      }>;
    }>(API.ai.generateTestcase, { ...payload, preview: true });
  },
  /** AI 生成功能测试用例并直接入库 */
  generateTestcases(payload: {
    projectId: string; requirement: string; moduleId?: string;
    testType?: string; level?: string; count?: number; userHint?: string;
  }) {
    return post<{ ok: boolean; created: number; ids: string[]; tokensUsed?: number }>(
      API.ai.generateTestcase, { ...payload, preview: false },
    );
  },
  /** 测试 LLM 配置连通性（必须带 projectId：后端按项目隔离取配置） */
  testAiConfig(id: string, projectId: string) {
    return post<{ ok: boolean; model?: string; content?: string; tokensUsed?: number; error?: string }>(API.ai.configTest(id), { projectId });
  },
  /** 获取 OpenAI 兼容模型列表（传 id 可沿用已存密钥） */
  fetchAiModels(payload: { id?: string; apiUrl?: string; apiKey?: string; projectId?: string }) {
    return post<{ ok: boolean; models: string[]; error?: string }>(API.ai.configs + "/fetch-models", payload);
  },

  // ── 测试用例管理 ──
  testcaseCenter: {
    modules: {
      list(projectId: string) {
        return get<{ items: TestcaseModule[]; total: number }>(API.testcaseCenter.modules, { params: { projectId } });
      },
      create(data: Partial<TestcaseModule> & { projectId: string }) {
        return post<TestcaseModule>(API.testcaseCenter.modules, data);
      },
      update(id: string, data: Partial<TestcaseModule> & { projectId: string }) {
        return put<TestcaseModule>(API.testcaseCenter.module(id), data);
      },
      remove(id: string, projectId: string) {
        return del(API.testcaseCenter.module(id), { params: { projectId } });
      },
    },
    testcases: {
      list(params: Record<string, string | number | undefined>) {
        return get<{ items: FunctionalTestcase[]; total: number }>(API.testcaseCenter.testcases, { params });
      },
      get(id: string, projectId: string) {
        return get<FunctionalTestcase>(API.testcaseCenter.testcase(id), { params: { projectId } });
      },
      create(data: TestcasePayload & { projectId: string }) {
        return post<FunctionalTestcase>(API.testcaseCenter.testcases, data);
      },
      update(id: string, data: TestcasePayload, projectId: string) {
        return put<FunctionalTestcase>(API.testcaseCenter.testcase(id), { ...data, projectId });
      },
      remove(id: string, projectId: string) {
        return del(API.testcaseCenter.testcase(id), { params: { projectId } });
      },
      /** FIX-TC-REWORK：复制用例（新名 -副本、状态回待审核、步骤全量复制、新 display_no） */
      duplicate(id: string, projectId: string) {
        return post<FunctionalTestcase>(API.testcaseCenter.duplicate(id), { projectId });
      },
    },
    review(id: string, status: ReviewStatus, projectId: string) {
      return post<FunctionalTestcase>(API.testcaseCenter.review(id), { status, projectId });
    },
    /** 功能用例执行（三种模式：hybrid/script_only/ai_only）——FIX-C5: 执行可能超过 15s，默认超时 120s */
    execute(id: string, payload: {
      projectId: string;
      executionMode: "hybrid" | "script_only" | "ai_only";
      uiTestCaseId?: string;
      generatePlaywrightScript?: boolean;
      environmentConfigId?: string;
      browserType?: string;
      headless?: boolean;
      concurrency?: number;
    }, options?: { timeout?: number }) {
      return post<{ executionId: string; mode: string; uiTestCaseId: string; generateAsset: boolean }>(
        API.testcaseCenter.execute(id), payload, { timeout: 120000, ...options },
      );
    },
    batchDelete(ids: string[], projectId: string) {
      return post<{ ok: boolean; deleted: number }>(API.testcaseCenter.batchDelete, { ids, projectId });
    },
    batchUpdate(ids: string[], data: { level?: string; testType?: string; reviewStatus?: string }, projectId: string) {
      return post<{ ok: boolean; updated: number }>(API.testcaseCenter.batchUpdate, { ids, ...data, projectId });
    },
    batchMove(ids: string[], moduleId: string, projectId: string) {
      return post<{ ok: boolean; moved: number }>(API.testcaseCenter.batchMove, { ids, moduleId, projectId });
    },
    batchCreate(rows: Array<Record<string, any>> & { projectId?: string }) {
      return post<{ ok: boolean; created: number; ids: string[] }>(API.testcaseCenter.batchCreate, { rows } as any);
    },
    suites: {
      list(projectId: string) {
        return get<{ items: TestSuite[]; total: number }>(API.testcaseCenter.suites, { params: { projectId } });
      },
      create(data: Partial<TestSuite> & { projectId: string }) {
        return post<TestSuite>(API.testcaseCenter.suites, data);
      },
      update(id: string, data: Partial<TestSuite>, projectId: string) {
        return put<TestSuite>(API.testcaseCenter.suite(id), { ...data, projectId });
      },
      remove(id: string, projectId: string) {
        return del(API.testcaseCenter.suite(id), { params: { projectId } });
      },
    },
    /** 导出用例 Excel（返回 blob 与文件名） */
    async exportExcel(projectId: string, ids?: string[]) {
      const query = new URLSearchParams({ projectId });
      if (ids?.length) query.set("ids", ids.join(","));
      const res = await fetch(`${API.testcaseCenter.exportExcel}?${query.toString()}`);
      if (!res.ok) {
        let error = `HTTP ${res.status}`;
        try { const body = await res.json(); error = body?.error || error; } catch { /* 非 JSON */ }
        return { ok: false as const, blob: null, filename: "", error };
      }
      const disposition = res.headers.get("Content-Disposition") || "";
      const match = disposition.match(/filename\*=UTF-8''([^;]+)/i) || disposition.match(/filename="?([^";]+)"?/i);
      const filename = match ? decodeURIComponent(match[1]) : "测试用例.xlsx";
      return { ok: true as const, blob: await res.blob(), filename, error: "" };
    },
    /** 导入用例 Excel（base64 上传） */
    importExcel(projectId: string, fileBase64: string) {
      return post<{ ok: boolean; imported: number; total: number; errors: string[] }>(API.testcaseCenter.importExcel, { projectId, fileBase64 });
    },
  },

  /** UI 用例运行（SP3） */
  runUiTestcase(id: string, projectId: string, environmentConfigId?: string) {
    return post<{ executionId: string; status: string }>(API.autotest.ui.testcaseRun(id), { projectId, environmentConfigId });
  },
  /** UI 批量运行（SP3）：后端异步提交后返回批次标识与状态 */
  runUiBatch(payload: { projectId: string; name: string; caseIds: string[]; environmentConfigId?: string }) {
    return post<{ batchId: string; total: number; status: number }>(API.autotest.ui.batchRun, payload);
  },
  actuatorHeartbeat(id: string, payload: { busySlots: number }) {
    return post<Actuator>(API.autotest.ui.actuatorHeartbeat(id), payload);
  },

  /** 执行机注册（SP3 使用） */
  registerActuator(data: Partial<Actuator>) {
    return post<Actuator>(`${API.autotest.ui.actuators}/register`, data);
  },
  /** 获取执行 Trace（SP3 使用） */
  getTrace(id: string, projectId: string) {
    return get<{ traceData: string; log: string }>(API.autotest.ui.trace(id), { params: { projectId } });
  },
  /** UI 自动化 AI 探索：预览探索计划（LLM 设计页面/元素/用例，不落库）；skillId 可选——注入选中 Skill 指令。FIX-C5: 默认超时 120s */
  uiExplorePreview(payload: { projectId: string; requirement: string; baseUrl?: string; userHint?: string; caseCount?: number; skillId?: string }, options?: { timeout?: number }) {
    return post<any>(API.autotest.ui.explorePreview, payload, { timeout: 120000, ...options });
  },
  /** UI 自动化 AI 探索：落地探索计划（自动创建页面/元素/页面步骤/用例） */
  uiExploreApply(payload: { projectId: string; moduleId?: string; plan: any }) {
    return post<any>(API.autotest.ui.exploreApply, payload);
  },

  // ── APP 自动化（移动端）──
  appAutomation: {
    devices: {
      list(projectId: string) {
        return get<{ items: AppDevice[]; total: number }>(API.autotest.app.devices, { params: { projectId } });
      },
      create(data: Partial<AppDevice> & { projectId: string }) {
        return post<AppDevice>(API.autotest.app.devices, data);
      },
      update(id: string, data: Partial<AppDevice>, projectId: string) {
        return put<AppDevice>(API.autotest.app.device(id), { ...data, projectId });
      },
      remove(id: string, projectId: string) {
        return del(API.autotest.app.device(id), { params: { projectId } });
      },
    },
    apps: {
      list(projectId: string) {
        return get<{ items: AppInfo[]; total: number }>(API.autotest.app.apps, { params: { projectId } });
      },
      create(data: Partial<AppInfo> & { projectId: string }) {
        return post<AppInfo>(API.autotest.app.apps, data);
      },
      update(id: string, data: Partial<AppInfo>, projectId: string) {
        return put<AppInfo>(API.autotest.app.app(id), { ...data, projectId });
      },
      remove(id: string, projectId: string) {
        return del(API.autotest.app.app(id), { params: { projectId } });
      },
    },
    modules: {
      list(projectId: string) {
        return get<{ items: AppModule[]; total: number }>(API.autotest.app.modules, { params: { projectId } });
      },
      create(data: Partial<AppModule> & { projectId: string }) {
        return post<AppModule>(API.autotest.app.modules, data);
      },
      update(id: string, data: Partial<AppModule>, projectId: string) {
        return put<AppModule>(API.autotest.app.module(id), { ...data, projectId });
      },
      remove(id: string, projectId: string) {
        return del(API.autotest.app.module(id), { params: { projectId } });
      },
    },
    testcases: {
      list(params: Record<string, string | number | undefined>) {
        return get<{ items: AppTestcase[]; total: number }>(API.autotest.app.testcases, { params });
      },
      get(id: string, projectId: string) {
        return get<AppTestcase>(API.autotest.app.testcase(id), { params: { projectId } });
      },
      create(data: Partial<AppTestcase> & { projectId: string }) {
        return post<AppTestcase>(API.autotest.app.testcases, data);
      },
      update(id: string, data: Partial<AppTestcase>, projectId: string) {
        return put<AppTestcase>(API.autotest.app.testcase(id), { ...data, projectId });
      },
      remove(id: string, projectId: string) {
        return del(API.autotest.app.testcase(id), { params: { projectId } });
      },
    },
    /**
     * 执行单条 APP 用例（dryRun=true 只做结构装配，不连设备）。
     * FIX-C5: 真实执行需等 Appium 逐步跑完，远超默认 15s——默认超时放宽到 300s，可用 options.timeout 覆盖（不改变现有参数顺序）。
     */
    runTestcase(id: string, payload: { projectId: string; deviceId: string; appId?: string; dryRun?: boolean }, options?: { timeout?: number }) {
      return post<{ id: string; status: string; failedCount: number; totalSteps: number; log: string }>(
        API.autotest.app.testcaseRun(id), payload, { timeout: 300000, ...options },
      );
    },
    /** 批量执行 APP 用例——FIX-C5: 同上，默认超时 300s */
    batchRun(payload: { projectId: string; deviceId: string; appId?: string; testcaseIds: string[]; dryRun?: boolean }, options?: { timeout?: number }) {
      return post<{ batchId: string; total: number; passed: number; failed: number }>(
        API.autotest.app.batchRun, payload, { timeout: 300000, ...options },
      );
    },
    executions: {
      list(params: Record<string, string | number | undefined>) {
        return get<{ items: AppExecution[]; total: number }>(API.autotest.app.executions, { params });
      },
      get(id: string) {
        return get<AppExecution>(API.autotest.app.execution(id));
      },
    },
    /** APP 自动化 AI 探索：预览探索计划（LLM 设计用例+Appium 步骤，不落库）；skillId 可选——注入选中 Skill 指令。FIX-C5: 默认超时 120s */
    explorePreview(payload: { projectId: string; requirement: string; userHint?: string; caseCount?: number; skillId?: string }, options?: { timeout?: number }) {
      return post<any>(API.autotest.app.explorePreview, payload, { timeout: 120000, ...options });
    },
    /** APP 自动化 AI 探索：落地探索计划（可选自动创建模块 + 用例 + 步骤） */
    exploreApply(payload: { projectId: string; moduleId?: string; createModule?: boolean; moduleName?: string; plan: any }) {
      return post<any>(API.autotest.app.exploreApply, payload);
    },
  },

  // ── 任务中心 ──
  scheduledTasks: {
    list(params?: Record<string, string | number | undefined>) {
      return get<{ items: ScheduledTask[]; total: number }>(API.taskCenter.scheduledTasks, { params });
    },
    get(id: string, projectId: string) {
      return get<ScheduledTask>(API.taskCenter.scheduledTask(id), { params: { projectId } });
    },
    create(data: Partial<TaskFormData>) {
      return post<ScheduledTask>(API.taskCenter.scheduledTasks, data);
    },
    update(id: string, data: Partial<TaskFormData>, projectId: string) {
      return put<ScheduledTask>(API.taskCenter.scheduledTask(id), { ...data, projectId });
    },
    remove(id: string, projectId: string) {
      return del(API.taskCenter.scheduledTask(id), { params: { projectId } });
    },
    enable(id: string, projectId: string) { return post<ScheduledTask>(API.taskCenter.enable(id), { projectId }); },
    disable(id: string, projectId: string) { return post<ScheduledTask>(API.taskCenter.disable(id), { projectId }); },
    runNow(id: string, projectId: string) { return post<{ message: string }>(API.taskCenter.runNow(id), { projectId }); },
    executions(id: string, projectId?: string) {
      return get<{ items: TaskExecution[]; total: number }>(API.taskCenter.executions(id), { params: projectId ? { projectId } : undefined });
    },
    progress(id: string, projectId: string) {
      return get<TaskProgress>(API.taskCenter.progress(id), { params: { projectId } });
    },
  },
  taskExecutionLog(id: string, projectId: string) {
    return get<{ executionId: string; log: string; errorMessage: string; status: string; duration: string }>(
      API.taskCenter.executionLog(id), { params: { projectId } }
    );
  },
  removeTaskExecution(id: string, projectId: string) {
    return del(API.taskCenter.execution(id), { params: { projectId } });
  },
};
