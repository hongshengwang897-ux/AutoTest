/**
 * API 服务统一导出
 *
 * 使用示例：
 *   import { statsService, casesService } from "@/api/services";
 *   const { data } = await statsService.get();
 */
export { casesService } from "./cases";
export { executionsService } from "./executions";
export { reportsService } from "./reports";
export { elementsService } from "./elements";
export { environmentsService } from "./environments";
export { alertsService } from "./alerts";
export { statsService } from "./stats";
export { settingsService } from "./settings";
export { modulesService } from "./modules";
export { apiTestsService } from "./apiTests";
export { performanceTestsService } from "./performanceTests";
export { projectsService } from "./projects";
export { autotestService, entityService, ENTITY_ENDPOINTS } from "./autotest";
export { requirementReviewService, knowledgeService, mcpService, skillService, aiGenerateService } from "./p3";
export type { AigenCaseItem } from "./p3";

export type { CaseAssertionType, CaseItem, CaseStep, LocalRunnerStatus } from "./cases";
export type { ExecutionItem } from "./executions";
export type { ReportItem } from "./reports";
export type { ElementItem } from "./elements";
export type { EnvironmentItem } from "./environments";
export type { AlertItem } from "./alerts";
export type { DashboardStats } from "./stats";
export type { SettingsData } from "./settings";
export type { ModuleItem } from "./modules";
export type { ApiTestCase, ApiKeyValue, ApiAssertion, ApiExtraction, ApiTestExecution, ApiAssertionResult, PostmanImportResult, ApiCollectionSummary, ApiCollectionRun, ApiCollectionRunItem } from "./apiTests";
export type { PerformanceScenario, PerformanceRun, PerformanceMetric, PerformanceTransaction, PerformanceSlaResult, PerformanceCustomRequest } from "./performanceTests";
export type { EntityKind } from "./autotest";
