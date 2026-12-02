/**
 * WHartTest 改造 — 接口自动化 / UI 自动化 / AI 服务层骨架
 * 各实体遵循统一 CRUD 契约；后续 SP2/SP3/SP4 在此扩具体行为。
 */
import { get, post, put, del } from "../client";
import { API } from "../endpoints";
import type {
  ApiModule, UiModule, ApiInterface, ApiTestcase, ApiTestcaseStep, ApiInterfaceCase,
  ApiTaskSuite, ApiReport, UiPage, UiElement, UiPageSteps, UiTestcase,
  UiExecution, Actuator, UiPublicData, UiEnvConfig, UiAuthState,
  LlmConfig, AiPrompt, ChatSession, GlobalHeader, EnvVariable, DbConfig, CustomFunction,
} from "@/types/wharttest";

export type EntityKind = keyof typeof ENTITY_ENDPOINTS;

/** 实体 → 端点映射（列表/详情） */
export const ENTITY_ENDPOINTS = {
  apiModules: API.wharttest.api.modules,
  apiInterfaces: API.wharttest.api.interfaces,
  apiGlobalHeaders: API.wharttest.api.globalHeaders,
  apiEnvVariables: API.wharttest.api.envVariables,
  apiDbConfigs: API.wharttest.api.dbConfigs,
  apiFunctions: API.wharttest.api.functions,
  apiTags: API.wharttest.api.tags,
  apiCaseGroups: `${API.wharttest.api.caseGroups}`,
  apiTestcases: API.wharttest.api.testcases,
  apiInterfaceCases: API.wharttest.api.interfaceCases,
  apiTaskSuites: API.wharttest.api.taskSuites,
  apiReports: API.wharttest.api.reports,
  uiModules: API.wharttest.ui.modules,
  uiPages: API.wharttest.ui.pages,
  uiElements: API.wharttest.ui.elements,
  uiPageSteps: API.wharttest.ui.pageSteps,
  uiTestcases: API.wharttest.ui.testcases,
  uiExecutions: API.wharttest.ui.executions,
  uiActuators: API.wharttest.ui.actuators,
  uiPublicData: API.wharttest.ui.publicData,
  uiEnvConfigs: API.wharttest.ui.envConfigs,
  uiAuthStates: API.wharttest.ui.authStates,
  llmConfigs: API.ai.configs,
  prompts: API.ai.prompts,
  chatSessions: API.ai.sessions,
} as const;

/** 泛型实体服务：list/create/update/remove */
export function entityService<T extends { id: string }, K extends EntityKind>(kind: K) {
  const base = ENTITY_ENDPOINTS[kind];
  return {
    list(params?: Record<string, string | number | undefined>) {
      return get<{ items: T[]; total: number }>(base, { params });
    },
    get(id: string, params?: Record<string, string | number | undefined>) {
      return get<T>(`${base}/${id}`, { params });
    },
    create(data: Partial<T>) {
      return post<T>(base, data);
    },
    update(id: string, data: Partial<T>) {
      return put<T>(`${base}/${id}`, data);
    },
    remove(id: string) {
      return del(`${base}/${id}`);
    },
  };
}

export const wharttestService = {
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
      return get<{ items: ApiTestcaseStep[]; total: number }>(API.wharttest.api.steps, { params });
    },
  },
  apiTestcases: entityService<ApiTestcase, "apiTestcases">("apiTestcases"),
  apiInterfaceCases: entityService<ApiInterfaceCase, "apiInterfaceCases">("apiInterfaceCases"),
  apiTaskSuites: entityService<ApiTaskSuite, "apiTaskSuites">("apiTaskSuites"),
  apiReports: entityService<ApiReport, "apiReports">("apiReports"),
  uiModules: entityService<UiModule, "uiModules">("uiModules"),
  uiPages: entityService<UiPage, "uiPages">("uiPages"),
  uiElements: entityService<UiElement, "uiElements">("uiElements"),
  uiPageSteps: entityService<UiPageSteps, "uiPageSteps">("uiPageSteps"),
  uiTestcases: entityService<UiTestcase, "uiTestcases">("uiTestcases"),
  uiExecutions: entityService<UiExecution, "uiExecutions">("uiExecutions"),
  uiActuators: entityService<Actuator, "uiActuators">("uiActuators"),
  uiPublicData: entityService<UiPublicData, "uiPublicData">("uiPublicData"),
  uiEnvConfigs: entityService<UiEnvConfig, "uiEnvConfigs">("uiEnvConfigs"),
  uiAuthStates: entityService<UiAuthState, "uiAuthStates">("uiAuthStates"),
  llmConfigs: entityService<LlmConfig, "llmConfigs">("llmConfigs"),
  prompts: entityService<AiPrompt, "prompts">("prompts"),
  chatSessions: entityService<ChatSession, "chatSessions">("chatSessions"),

  /** 执行机心跳注册（SP3 使用） */
  registerActuator(data: Partial<Actuator>) {
    return post<Actuator>(`${API.wharttest.ui.actuators}/register`, data);
  },
  /** 获取执行 Trace（SP3 使用） */
  getTrace(id: string) {
    return get<{ traceData: string; log: string }>(API.wharttest.ui.trace(id));
  },
  /** AI 生成接口用例（SP4 使用） */
  generateApiCase(payload: unknown) {
    return post<{ sessionId: string }>(API.ai.generateApiCase, payload);
  },
  /** AI 生成 UI 用例（SP4 使用） */
  generateUiCase(payload: unknown) {
    return post<{ sessionId: string }>(API.ai.generateUiCase, payload);
  },
};
