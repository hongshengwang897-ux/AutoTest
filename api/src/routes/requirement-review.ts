/**
 * 需求评审 — 需求文档上传/粘贴 → AI 模块拆分 → 六维评分评审（对齐 WHartTest requirements app）
 *
 * 六维评分：完整度 completion / 清晰度 clarity / 一致性 consistency /
 * 可测性 testability / 可行性 feasibility / 逻辑性 logic（0-100，null=未产出）
 * 专项分析：每维度独立产出 issues / strengths / recommendations。
 * 状态流转：uploaded → processing → module_split → user_reviewing → ready_for_review
 *          → reviewing → review_completed / failed
 */
import { Router } from "express";
import type { DatabaseSync } from "node:sqlite";
import { createId, now } from "../data/db-util.js";
import { chatComplete, buildChatMessages } from "../ai/llm-client.js";
import { parseModelJson } from "./ai-orchestrator.js";
import { createEntityStore } from "./autotest-api-store.js";

type Row = Record<string, any>;
type Pid = (req: any) => string;

const DOC_STATUSES = ["uploaded", "processing", "module_split", "user_reviewing", "ready_for_review", "reviewing", "review_completed", "failed"] as const;
export const ISSUE_TYPES = ["specification", "clarity", "completeness", "consistency", "feasibility", "logic"] as const;
const PRIORITIES = ["high", "medium", "low"] as const;

/** 六维评分维度定义（key → 评审报告列 + 中文标签） */
export const REVIEW_DIMENSIONS = [
  { key: "completeness", column: "completeness_score", label: "完整性", aspect: "需求覆盖是否完整，有无遗漏场景/边界/异常流" },
  { key: "clarity", column: "clarity_score", label: "清晰度", aspect: "描述是否清晰无歧义，术语是否一致易懂" },
  { key: "consistency", column: "consistency_score", label: "一致性", aspect: "前后文是否自洽，有无互相矛盾的约定" },
  { key: "testability", column: "testability_score", label: "可测性", aspect: "验收条件是否可验证、可量化" },
  { key: "feasibility", column: "feasibility_score", label: "可行性", aspect: "技术上是否可实现，依赖与约束是否现实" },
  { key: "logic", column: "logic_score", label: "逻辑性", aspect: "业务流程与规则是否逻辑自洽" },
] as const;

function activeLlm(db: DatabaseSync, projectId: string): Row | null {
  // entityStore 展开为 camelCase（apiUrl/apiKey/model）——直接 SQL 返回的是 snake 原始行（api_url），读 apiUrl 会永远为空
  const store = createEntityStore(db, "ai_llm_configs");
  const items = store.list(projectId).items as Row[];
  return items.find((c) => c.isActive === true || c.isActive === 1) || null;
}

async function llmJson(db: DatabaseSync, projectId: string, system: string, prompt: string): Promise<Row> {
  const config = activeLlm(db, projectId);
  if (!config) throw new Error("未配置可用 LLM（请在「AI 能力 → LLM 配置」中启用）");
  const completion = await chatComplete(
    { apiUrl: String(config.apiUrl || ""), apiKey: String(config.apiKey || ""), model: String(config.model || "") },
    buildChatMessages(system, [], prompt),
  );
  db.prepare("INSERT INTO ai_token_usage (id, project_id, created_at, updated_at, config_id, session_id, module_key, input_tokens, output_tokens, total_tokens) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .run(createId(), projectId, now(), now(), String(config.id || ""), "", "requirement_review", 0, 0, Number(completion.tokensUsed) || 0);
  const parsed = parseModelJson(completion.content);
  if (!parsed || typeof parsed !== "object") throw new Error("模型未返回合法 JSON");
  return parsed as Row;
}

function docApi(row: Row): Row {
  return {
    id: String(row.id), projectId: String(row.project_id || ""), title: String(row.title || ""),
    description: String(row.description || ""), documentType: String(row.document_type || "md"),
    content: String(row.content || ""), status: String(row.status || "uploaded"),
    errorMessage: String(row.error_message || ""), version: String(row.version || "1.0"),
    wordCount: Number(row.word_count) || 0,
    createdAt: String(row.created_at || ""), updatedAt: String(row.updated_at || ""),
  };
}

function reportApi(row: Row, db: DatabaseSync): Row {
  const issues = (db.prepare("SELECT * FROM review_issues WHERE report_id=? ORDER BY CASE priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, created_at DESC").all(String(row.id)) as Row[]).map((i) => ({
    id: String(i.id), issueType: String(i.issue_type), priority: String(i.priority),
    title: String(i.title), description: String(i.description), suggestion: String(i.suggestion || ""),
    location: String(i.location || ""), isResolved: !!Number(i.is_resolved),
  }));
  let analyses: Row = {};
  try { analyses = JSON.parse(String(row.specialized_analyses || "{}")); } catch { analyses = {}; }
  return {
    id: String(row.id), documentId: String(row.document_id || ""),
    reviewer: String(row.reviewer || "AI需求评审助手"), reviewType: String(row.review_type || "comprehensive"),
    status: String(row.status || "pending"), progress: Number(row.progress) || 0,
    currentStep: String(row.current_step || ""), errorMessage: String(row.error_message || ""),
    overallRating: String(row.overall_rating || ""),
    scores: {
      completeness: row.completeness_score == null ? null : Number(row.completeness_score),
      clarity: row.clarity_score == null ? null : Number(row.clarity_score),
      consistency: row.consistency_score == null ? null : Number(row.consistency_score),
      testability: row.testability_score == null ? null : Number(row.testability_score),
      feasibility: row.feasibility_score == null ? null : Number(row.feasibility_score),
      logic: row.logic_score == null ? null : Number(row.logic_score),
    },
    issueStats: {
      total: Number(row.total_issues) || 0,
      high: Number(row.high_priority_issues) || 0,
      medium: Number(row.medium_priority_issues) || 0,
      low: Number(row.low_priority_issues) || 0,
    },
    summary: String(row.summary || ""), recommendations: String(row.recommendations || ""),
    specializedAnalyses: analyses, issues,
    createdAt: String(row.created_at || ""),
  };
}

/** 六维评审单维度 prompt */
function dimensionPrompt(dim: (typeof REVIEW_DIMENSIONS)[number], content: string): string {
  return `请从「${dim.label}」维度评审以下需求文档。评审关注点：${dim.aspect}。

只输出 JSON（不要 markdown）：
{
  "score": 0-100 的整数评分,
  "summary": "该维度整体评价（100 字内）",
  "issues": [{"priority":"high|medium|low","title":"问题标题","description":"问题描述","suggestion":"改进建议","location":"所在章节/位置"}],
  "strengths": ["做得好的点"],
  "recommendations": ["改进建议"]
}

## 需求文档内容
${content.slice(0, 12000)}`;
}

/** 后台逐维评审：进度实时回写 review_reports，完成后落报告/问题/专项分析 */
async function runReviewInBackground(db: DatabaseSync, projectId: string, reportId: string, docId: string, content: string): Promise<void> {
  const analyses: Row = {};
  const scoreCols: Record<string, number | null> = {};
  let totalIssues = 0, high = 0, medium = 0, low = 0;
  const issueInsert = db.prepare("INSERT INTO review_issues (id, project_id, created_at, updated_at, report_id, issue_type, priority, title, description, suggestion, location) VALUES (?,?,?,?,?,?,?,?,?,?,?)");
  const summaries: string[] = [];
  try {
    for (let i = 0; i < REVIEW_DIMENSIONS.length; i += 1) {
      const dim = REVIEW_DIMENSIONS[i];
      db.prepare("UPDATE review_reports SET progress=?, current_step=?, updated_at=? WHERE id=?")
        .run(i / REVIEW_DIMENSIONS.length, `评审中：${dim.label}`, now(), reportId);
      try {
        const result = await llmJson(db, projectId, "你是资深需求评审专家，只输出 JSON。", dimensionPrompt(dim, content));
        const score = Math.min(100, Math.max(0, Math.round(Number(result.score) || 0)));
        scoreCols[dim.column] = score;
        analyses[dim.key] = {
          score, label: dim.label, summary: String(result.summary || ""),
          strengths: Array.isArray(result.strengths) ? result.strengths.map(String).slice(0, 10) : [],
          recommendations: Array.isArray(result.recommendations) ? result.recommendations.map(String).slice(0, 10) : [],
          issues: Array.isArray(result.issues) ? result.issues : [],
        };
        summaries.push(`【${dim.label}】${score} 分：${String(result.summary || "")}`);
        for (const issue of (Array.isArray(result.issues) ? result.issues : []).slice(0, 20)) {
          if (!issue || typeof issue !== "object") continue;
          const priority = PRIORITIES.includes(String(issue.priority) as any) ? String(issue.priority) : "medium";
          issueInsert.run(createId(), projectId, now(), now(), reportId, dim.key, priority,
            String(issue.title || "未命名问题").slice(0, 200), String(issue.description || ""),
            String(issue.suggestion || ""), String(issue.location || "").slice(0, 200));
          totalIssues += 1;
          if (priority === "high") high += 1; else if (priority === "medium") medium += 1; else low += 1;
        }
      } catch (dimErr: any) {
        // 单维度失败：该维评分记 null（未产出），不掩盖整体评审
        scoreCols[dim.column] = null;
        analyses[dim.key] = { score: null, label: dim.label, error: String(dimErr?.message || dimErr).slice(0, 300) };
      }
    }
    // 总评：各维均分映射等级
    const valid = Object.values(scoreCols).filter((v): v is number => v != null);
    const avg = valid.length ? Math.round(valid.reduce((a, b) => a + b, 0) / valid.length) : null;
    const rating = avg == null ? "" : avg >= 90 ? "excellent" : avg >= 80 ? "good" : avg >= 70 ? "average" : avg >= 60 ? "needs_improvement" : "poor";
    const s = (v: number | null | undefined) => (v == null ? null : Math.round(v));
    db.prepare(
      `UPDATE review_reports SET status='completed', progress=1, current_step='评审完成', overall_rating=?,
         completeness_score=?, clarity_score=?, consistency_score=?,
         testability_score=?, feasibility_score=?, logic_score=?,
         total_issues=?, high_priority_issues=?, medium_priority_issues=?, low_priority_issues=?,
         summary=?, recommendations=?, specialized_analyses=?, updated_at=? WHERE id=?`,
    ).run(
      rating,
      s(scoreCols.completeness_score), s(scoreCols.clarity_score), s(scoreCols.consistency_score),
      s(scoreCols.testability_score), s(scoreCols.feasibility_score), s(scoreCols.logic_score),
      totalIssues, high, medium, low,
      summaries.join("\n"), "", JSON.stringify(analyses), now(), reportId,
    );
    db.prepare("UPDATE requirement_documents SET status='review_completed', updated_at=? WHERE id=?").run(now(), docId);
  } catch (err: any) {
    db.prepare("UPDATE review_reports SET status='failed', error_message=?, current_step='评审失败', updated_at=? WHERE id=?")
      .run(String(err?.message || err).slice(0, 500), now(), reportId);
    db.prepare("UPDATE requirement_documents SET status='failed', error_message=?, updated_at=? WHERE id=?")
      .run(String(err?.message || err).slice(0, 500), now(), docId);
  }
}

/** 文档 CRUD 子路由 */
function docRoutes(db: DatabaseSync, pid: Pid): Router {
  const router = Router();
  router.get("/documents", (req, res) => {
    const rows = db.prepare("SELECT * FROM requirement_documents WHERE project_id=? ORDER BY created_at DESC").all(pid(req)) as Row[];
    res.json({ items: rows.map(docApi), total: rows.length });
  });

  router.post("/documents", (req, res) => {
    const projectId = pid(req);
    if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
    const title = String(req.body?.title || "").trim();
    const content = String(req.body?.content || "");
    if (!title) { res.status(400).json({ error: "文档标题必填" }); return; }
    if (!content.trim()) { res.status(400).json({ error: "文档内容不能为空（粘贴文本或填写 Markdown）" }); return; }
    const id = createId();
    db.prepare("INSERT INTO requirement_documents (id, project_id, created_at, updated_at, title, description, document_type, content, status, word_count) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(id, projectId, now(), now(), title, String(req.body?.description || ""), String(req.body?.documentType || "md"), content, "uploaded", content.length);
    res.status(201).json(docApi(db.prepare("SELECT * FROM requirement_documents WHERE id=?").get(id) as Row));
  });

  router.get("/documents/:id", (req, res) => {
    const row = db.prepare("SELECT * FROM requirement_documents WHERE id=? AND project_id=?").get(req.params.id, pid(req)) as Row | undefined;
    if (!row) { res.status(404).json({ error: "not found" }); return; }
    const modules = (db.prepare("SELECT * FROM requirement_modules WHERE document_id=? ORDER BY sort_order ASC").all(String(row.id)) as Row[]).map((m) => ({
      id: String(m.id), title: String(m.title), content: String(m.content),
      sortOrder: Number(m.sort_order) || 0, isAutoGenerated: !!Number(m.is_auto_generated),
    }));
    const reports = (db.prepare("SELECT * FROM review_reports WHERE document_id=? ORDER BY created_at DESC").all(String(row.id)) as Row[]).map((r) => reportApi(r, db));
    res.json({ ...docApi(row), modules, reports });
  });

  router.delete("/documents/:id", (req, res) => {
    const id = req.params.id;
    const row = db.prepare("SELECT id FROM requirement_documents WHERE id=? AND project_id=?").get(id, pid(req)) as Row | undefined;
    if (!row) { res.status(404).json({ error: "not found" }); return; }
    db.prepare("DELETE FROM review_issues WHERE report_id IN (SELECT id FROM review_reports WHERE document_id=?)").run(id);
    db.prepare("DELETE FROM review_reports WHERE document_id=?").run(id);
    db.prepare("DELETE FROM requirement_modules WHERE document_id=?").run(id);
    db.prepare("DELETE FROM requirement_documents WHERE id=?").run(id);
    res.json({ ok: true });
  });

  return router;
}

/** AI 拆分 + 六维评审 子路由 */
function reviewRoutes(db: DatabaseSync, pid: Pid): Router {
  const router = Router();
  router.post("/documents/:id/split", async (req, res) => {
    const projectId = pid(req);
    const row = db.prepare("SELECT * FROM requirement_documents WHERE id=? AND project_id=?").get(req.params.id, projectId) as Row | undefined;
    if (!row) { res.status(404).json({ error: "not found" }); return; }
    db.prepare("UPDATE requirement_documents SET status='processing', updated_at=? WHERE id=?").run(now(), String(row.id));
    try {
      const parsed = await llmJson(db, projectId, "你是需求分析专家，只输出 JSON。", `请把以下需求文档拆分为功能模块。只输出 JSON：
{"modules":[{"title":"模块名称","content":"该模块的完整需求内容","confidence":0.95}]}

拆分原则：按业务功能边界拆分（通常 3-10 个模块）；每个模块内容保持原文语义完整；标题简短准确。

## 需求文档
${String(row.content || "").slice(0, 15000)}`);
      const modules: Row[] = Array.isArray(parsed.modules) ? parsed.modules : [];
      if (!modules.length) throw new Error("模型未拆分出任何模块");
      db.prepare("DELETE FROM requirement_modules WHERE document_id=?").run(String(row.id));
      const insert = db.prepare("INSERT INTO requirement_modules (id, project_id, created_at, updated_at, document_id, title, content, sort_order, is_auto_generated, confidence_score) VALUES (?,?,?,?,?,?,?,?,?,?)");
      modules.forEach((m, i) => insert.run(createId(), projectId, now(), now(), String(row.id), String(m.title || `模块 ${i + 1}`), String(m.content || ""), i, 1, Number(m.confidence) || 0));
      db.prepare("UPDATE requirement_documents SET status='module_split', last_split_level=?, updated_at=? WHERE id=?")
        .run(String(req.body?.splitLevel || "h2"), now(), String(row.id));
      res.json({ ok: true, count: modules.length });
    } catch (err: any) {
      db.prepare("UPDATE requirement_documents SET status='failed', error_message=?, updated_at=? WHERE id=?")
        .run(String(err?.message || err).slice(0, 500), now(), String(row.id));
      res.status(400).json({ error: err?.message || "模块拆分失败" });
    }
  });

  router.post("/documents/:id/review", async (req, res) => {
    const projectId = pid(req);
    const row = db.prepare("SELECT * FROM requirement_documents WHERE id=? AND project_id=?").get(req.params.id, projectId) as Row | undefined;
    if (!row) { res.status(404).json({ error: "not found" }); return; }
    const content = String(row.content || "");
    if (!content.trim()) { res.status(400).json({ error: "文档内容为空" }); return; }

    const reportId = createId();
    db.prepare("INSERT INTO review_reports (id, project_id, created_at, updated_at, document_id, status, current_step) VALUES (?,?,?,?,?,?,?)")
      .run(reportId, projectId, now(), now(), String(row.id), "in_progress", "启动评审");
    db.prepare("UPDATE requirement_documents SET status='reviewing', updated_at=? WHERE id=?").run(now(), String(row.id));
    // 后台逐维评审，立即返回 reportId
    void runReviewInBackground(db, projectId, reportId, String(row.id), content).catch((err) => console.error("[需求评审] 后台评审异常:", err));
    res.json({ reportId });
  });

  return router;
}

/** 报告查询 + 问题解决 子路由 */
function reportRoutes(db: DatabaseSync): Router {
  const router = Router();
  router.get("/reports/:id", (req, res) => {
    const row = db.prepare("SELECT * FROM review_reports WHERE id=?").get(req.params.id) as Row | undefined;
    if (!row) { res.status(404).json({ error: "not found" }); return; }
    res.json(reportApi(row, db));
  });
  router.post("/issues/:id/resolve", (req, res) => {
    const resolved = req.body?.resolved !== false;
    const result = db.prepare("UPDATE review_issues SET is_resolved=?, resolution_note=?, updated_at=? WHERE id=?")
      .run(resolved ? 1 : 0, String(req.body?.note || ""), now(), req.params.id);
    if (Number(result.changes) === 0) { res.status(404).json({ error: "issue 不存在" }); return; }
    res.json({ ok: true });
  });
  return router;
}

export function createRequirementReviewRouter(db: DatabaseSync, pid: Pid): Router {
  const router = Router();
  router.use(docRoutes(db, pid));
  router.use(reviewRoutes(db, pid));
  router.use(reportRoutes(db));
  return router;
}

/** 挂载入口（index.ts 使用）：db 由调用方注入，模块加载期不再打开真实数据库（测试可安全 import） */
export function createRequirementRouter(db: DatabaseSync): Router {
  const router = Router();
  const pid: Pid = (req) => String(req.query.projectId || req.body?.projectId || "");
  router.use(createRequirementReviewRouter(db, pid));
  return router;
}
