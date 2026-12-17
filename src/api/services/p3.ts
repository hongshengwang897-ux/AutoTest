/**
 * P3 模块服务层 — 需求评审 / 知识库 RAG / MCP 集成 / Skill 沙箱
 * projectId 由页面显式传入（与 autotest 服务层约定一致）。
 */
import { get, post, put, del } from "../client";
import { API } from "../endpoints";
import type {
  RequirementDocument, ReviewReport, KnowledgeBase, KnowledgeDocument, SearchResult,
  McpConfig, McpTool, McpHitlRequest, Skill, SkillExecution,
} from "@/types/p3";

// ── 需求驱动 AI 生成测试用例（FIX-AIGEN） ──
export interface AigenCaseItem { id: string; name: string; testType: string }

export const aiGenerateService = {
  prompts(projectId: string) {
    return get<{ items: Array<{ id: string; name: string; type: string; content: string; isActive: boolean }>; total: number }>(
      API.ai.prompts, { params: { projectId } },
    );
  },
  fromRequirement(
    projectId: string,
    payload: {
      documentId: string; moduleIds: string[]; promptId?: string; knowledgeBaseId?: string;
      saveModuleId: string; genMode: "full" | "titles" | "kb_supplement" | "knowledge"; testTypes: string[];
    },
  ) {
    return post<{ ok: boolean; created: number; cases: AigenCaseItem[]; tokensUsed: number; message?: string }>(
      API.ai.generateFromRequirement, { ...payload, projectId }, { timeout: 300000 },
    );
  },
  /** FIX-AIGEN-UI：功能用例列表（供「AI 生成 UI 自动化测试用例」弹窗选择，前端过滤已绑定项） */
  functionalCases(projectId: string) {
    return get<{ items: Array<{ id: string; name: string; precondition: string; uiTestcaseId: string; reviewStatus: string }> }>(
      API.testcaseCenter.testcases, { params: { projectId, limit: "500" } },
    );
  },
  uiFromFunctional(
    projectId: string,
    payload: {
      testcaseIds: string[]; saveModuleId: string; envConfigId: string;
      authMode: "existing_login" | "account_password" | "none"; authStateId?: string;
      businessDescription?: string; trialRun?: boolean;
    },
  ) {
    return post<{
      ok: boolean; total: number; boundCount: number; generatedCount: number;
      results: Array<{ testcaseId: string; name: string; uiCaseId?: string; trial: string; bound: boolean; message: string }>;
    }>(API.ai.generateUiCasesFromFunctional, { ...payload, projectId }, { timeout: 600000 });
  },
};

// ── 需求评审 ──
export const requirementReviewService = {  list(projectId: string) { return get<{ items: RequirementDocument[]; total: number }>(API.requirementReview.documents, { params: { projectId } }); },
  get(id: string, projectId: string) { return get<RequirementDocument>(API.requirementReview.document(id), { params: { projectId } }); },
  create(projectId: string, data: { title: string; content: string; description?: string; documentType?: string }) {
    return post<RequirementDocument>(API.requirementReview.documents, { ...data, projectId }, { timeout: 30000 });
  },
  remove(id: string, projectId: string) { return del<{ ok: boolean }>(API.requirementReview.document(id), { params: { projectId } }); },
  split(id: string, projectId: string) { return post<{ ok: boolean; count: number }>(API.requirementReview.split(id), { projectId }, { timeout: 120000 }); },
  review(id: string, projectId: string) { return post<{ reportId: string }>(API.requirementReview.review(id), { projectId }, { timeout: 30000 }); },
  report(id: string) { return get<ReviewReport>(API.requirementReview.report(id)); },
  resolveIssue(id: string, resolved: boolean, note?: string) {
    return post<{ ok: boolean }>(API.requirementReview.resolveIssue(id), { resolved, note });
  },
};

// ── 知识库 ──
export const knowledgeService = {
  listBases(projectId: string) { return get<{ items: KnowledgeBase[]; total: number }>(API.knowledge.bases, { params: { projectId } }); },
  createBase(projectId: string, data: { name: string; description?: string; chunkSize?: number; chunkOverlap?: number }) {
    return post<KnowledgeBase>(API.knowledge.bases, { ...data, projectId });
  },
  updateBase(projectId: string, id: string, data: Partial<Pick<KnowledgeBase, "name" | "description" | "isActive" | "chunkSize" | "chunkOverlap">>) {
    return put<KnowledgeBase>(API.knowledge.base(id), { ...data, projectId });
  },
  deleteBase(projectId: string, id: string) { return del<{ ok: boolean }>(API.knowledge.base(id), { params: { projectId } }); },
  listDocuments(projectId: string, kbId: string) { return get<{ items: KnowledgeDocument[]; total: number }>(API.knowledge.documents(kbId), { params: { projectId } }); },
  addDocument(projectId: string, kbId: string, data: { title: string; content?: string; documentType?: string; url?: string }) {
    return post<KnowledgeDocument & { chunkCount: number }>(API.knowledge.documents(kbId), { ...data, projectId }, { timeout: 60000 });
  },
  /** 上传文档文件（Word/PDF/Markdown/TXT 等）：前端读文件转 base64，后端按扩展名解析入库 */
  uploadDocument(projectId: string, kbId: string, data: { filename: string; contentBase64: string }) {
    return post<KnowledgeDocument & { chunkCount: number }>(API.knowledge.documentsUpload(kbId), { ...data, projectId }, { timeout: 120000 });
  },
  rechunk(projectId: string, id: string) { return post<{ ok: boolean; chunkCount: number }>(API.knowledge.rechunk(id), { projectId }, { timeout: 60000 }); },
  deleteDocument(projectId: string, id: string) { return del<{ ok: boolean }>(API.knowledge.document(id), { params: { projectId } }); },
  search(projectId: string, query: string, kbIds?: string[], topK = 5) {
    return post<SearchResult>(API.knowledge.search, { query, kbIds, topK, projectId }, { timeout: 30000 });
  },
};

// ── MCP ──
export const mcpService = {
  listConfigs(projectId?: string) { return get<{ items: McpConfig[]; total: number }>(API.mcp.configs, projectId ? { params: { projectId } } : undefined); },
  createConfig(projectId: string, data: { name: string; url: string; transport?: string; headers?: Record<string, string>; requireHitl?: boolean; hitlTools?: string[]; isActive?: boolean }) {
    return post<McpConfig>(API.mcp.configs, { ...data, projectId });
  },
  updateConfig(id: string, data: Partial<Pick<McpConfig, "name" | "url" | "transport" | "headers" | "isActive" | "requireHitl" | "hitlTools">>) {
    return put<McpConfig>(API.mcp.config(id), { ...data });
  },
  deleteConfig(id: string) { return del<{ ok: boolean }>(API.mcp.config(id)); },
  sync(id: string) { return post<{ ok: boolean; count: number; tools: Array<{ name: string; description: string }> }>(API.mcp.sync(id), {}, { timeout: 60000 }); },
  listTools(id: string) { return get<{ items: McpTool[]; total: number }>(API.mcp.tools(id)); },
  callTool(id: string, toolName: string, args: Record<string, unknown>) {
    return post<Record<string, unknown>>(API.mcp.call(id, toolName), { arguments: args }, { timeout: 90000 });
  },
  requests(status = "pending") { return get<{ items: McpHitlRequest[]; total: number }>(API.mcp.requests, { params: { status } }); },
  resolve(id: string, decision: "approved" | "rejected", resolvedBy = "user") {
    return post<{ ok: boolean; status: string }>(API.mcp.resolve(id), { decision, resolvedBy });
  },
};

// ── Skill ──
export const skillService = {
  list(projectId: string) { return get<{ items: Skill[]; total: number }>(API.skills.root, { params: { projectId } }); },
  createByContent(projectId: string, data: { name?: string; description?: string; skillContent: string }) {
    return post<Skill>(API.skills.root, { ...data, projectId }, { timeout: 60000 });
  },
  createByZip(projectId: string, zipBase64: string) {
    return post<Skill>(API.skills.root, { zipBase64, projectId }, { timeout: 120000 });
  },
  update(id: string, data: Partial<Pick<Skill, "name" | "description" | "isActive">>) {
    return put<Skill>(API.skills.skill(id), { ...data });
  },
  remove(id: string) { return del<{ ok: boolean }>(API.skills.skill(id)); },
  execute(projectId: string, id: string, command: string, timeoutMs?: number) {
    return post<{ executionId: string }>(API.skills.execute(id), { command, timeoutMs, projectId }, { timeout: 30000 });
  },
  execution(id: string) { return get<SkillExecution>(API.skills.execution(id)); },
  executions(id: string) { return get<{ items: SkillExecution[]; total: number }>(API.skills.executions(id)); },
};
