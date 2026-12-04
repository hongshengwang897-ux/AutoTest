/**
 * 知识库 / RAG — 知识库、文档、分块与 BM25 检索（对齐 WHartTest knowledge app）
 *
 * 本地化说明：WHartTest 用 Dense+BM25 混合检索 + RRF 融合 + Reranker 精排；
 * 本地无向量数据库依赖，实现其中的 BM25 稀疏通路（knowledge/bm25.ts），
 * knowledge_chunks.vector_id 字段保留，配置 embedding 服务后可升级为混合检索。
 */
import { Router } from "express";
import type { DatabaseSync } from "node:sqlite";
import { getDb } from "../data/db.js";
import { createId, now } from "../data/db-util.js";
import { bm25Search, chunkText, type ChunkDoc } from "../autotest/bm25.js";

type Row = Record<string, any>;
type Pid = (req: any) => string;

const DOC_TYPES = ["txt", "md", "csv", "json", "html", "url"] as const;

function kbApi(row: Row): Row {
  return {
    id: String(row.id), projectId: String(row.project_id || ""),
    name: String(row.name || ""), description: String(row.description || ""),
    isActive: !!Number(row.is_active ?? 1),
    chunkSize: Number(row.chunk_size) || 1000, chunkOverlap: Number(row.chunk_overlap) || 200,
    documentCount: Number(row.document_count) || 0, chunkCount: Number(row.chunk_count) || 0,
    createdAt: String(row.created_at || ""), updatedAt: String(row.updated_at || ""),
  };
}

function docApi(row: Row): Row {
  return {
    id: String(row.id), kbId: String(row.kb_id || ""), title: String(row.title || ""),
    documentType: String(row.document_type || "txt"), content: String(row.content || ""),
    url: String(row.url || ""), status: String(row.status || "pending"),
    errorMessage: String(row.error_message || ""),
    fileSize: Number(row.file_size) || 0, wordCount: Number(row.word_count) || 0,
    chunkCount: Number(row.chunk_count) || 0,
    createdAt: String(row.created_at || ""), updatedAt: String(row.updated_at || ""),
  };
}

/** 重新分块一个文档（删除旧块 → 切块 → 写入） */
export function rechunkDocument(db: DatabaseSync, projectId: string, document: Row, kb: Row): number {
  const content = String(document.content || "");
  db.prepare("DELETE FROM knowledge_chunks WHERE document_id=?").run(String(document.id));
  if (!content.trim()) return 0;
  const pieces = chunkText(content, Number(kb.chunk_size) || 1000, Number(kb.chunk_overlap) || 200);
  const insert = db.prepare("INSERT INTO knowledge_chunks (id, project_id, created_at, updated_at, document_id, kb_id, chunk_index, content, start_index, end_index) VALUES (?,?,?,?,?,?,?,?,?,?)");
  pieces.forEach((p, i) => {
    insert.run(createId(), projectId, now(), now(), String(document.id), String(kb.id), i, p.content, p.startIndex, p.endIndex);
  });
  db.prepare("UPDATE knowledge_documents SET status='completed', word_count=?, chunk_count=?, error_message='', updated_at=? WHERE id=?")
    .run(content.length, pieces.length, now(), String(document.id));
  return pieces.length;
}

/** 知识库 CRUD 子路由 */
function baseRoutes(db: DatabaseSync, pid: Pid): Router {
  const router = Router();
  router.get("/bases", (req, res) => {
    const rows = db.prepare(
      `SELECT k.*, (SELECT COUNT(*) FROM knowledge_documents d WHERE d.kb_id=k.id) AS document_count,
              (SELECT COUNT(*) FROM knowledge_chunks c WHERE c.kb_id=k.id) AS chunk_count
       FROM knowledge_bases k WHERE k.project_id=? ORDER BY k.created_at DESC`,
    ).all(pid(req)) as Row[];
    res.json({ items: rows.map(kbApi), total: rows.length });
  });

  router.post("/bases", (req, res) => {
    const projectId = pid(req);
    const name = String(req.body?.name || "").trim();
    if (!projectId || !name) { res.status(400).json({ error: "projectId 与 name 必填" }); return; }
    const id = createId();
    db.prepare("INSERT INTO knowledge_bases (id, project_id, created_at, updated_at, name, description, is_active, chunk_size, chunk_overlap) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(id, projectId, now(), now(), name, String(req.body?.description || ""), 1,
        Math.max(200, Number(req.body?.chunkSize) || 1000), Math.max(0, Number(req.body?.chunkOverlap) || 200));
    res.status(201).json(kbApi(db.prepare("SELECT * FROM knowledge_bases WHERE id=?").get(id) as Row));
  });

  router.put("/bases/:id", (req, res) => {
    const projectId = pid(req);
    const row = db.prepare("SELECT * FROM knowledge_bases WHERE id=? AND project_id=?").get(req.params.id, projectId) as Row | undefined;
    if (!row) { res.status(404).json({ error: "not found" }); return; }
    const sets: string[] = ["updated_at=?"]; const params: any[] = [now()];
    if (req.body?.name !== undefined) { sets.push("name=?"); params.push(String(req.body.name)); }
    if (req.body?.description !== undefined) { sets.push("description=?"); params.push(String(req.body.description)); }
    if (req.body?.isActive !== undefined) { sets.push("is_active=?"); params.push(req.body.isActive ? 1 : 0); }
    if (req.body?.chunkSize !== undefined) { sets.push("chunk_size=?"); params.push(Math.max(200, Number(req.body.chunkSize) || 1000)); }
    if (req.body?.chunkOverlap !== undefined) { sets.push("chunk_overlap=?"); params.push(Math.max(0, Number(req.body.chunkOverlap) || 0)); }
    params.push(String(row.id));
    db.prepare(`UPDATE knowledge_bases SET ${sets.join(",")} WHERE id=?`).run(...params);
    res.json(kbApi(db.prepare("SELECT * FROM knowledge_bases WHERE id=?").get(String(row.id)) as Row));
  });

  router.delete("/bases/:id", (req, res) => {
    const projectId = pid(req);
    const id = req.params.id;
    db.prepare("DELETE FROM knowledge_chunks WHERE kb_id=? AND project_id=?").run(id, projectId);
    db.prepare("DELETE FROM knowledge_documents WHERE kb_id=? AND project_id=?").run(id, projectId);
    const changes = db.prepare("DELETE FROM knowledge_bases WHERE id=? AND project_id=?").run(id, projectId).changes;
    if (!changes) { res.status(404).json({ error: "not found" }); return; }
    res.json({ ok: true });
  });

  return router;
}

/** 文档入库 / 重新分块 / 删除 子路由 */
function documentRoutes(db: DatabaseSync, pid: Pid): Router {
  const router = Router();
  router.get("/bases/:id/documents", (req, res) => {
    const rows = db.prepare(
      `SELECT d.*, (SELECT COUNT(*) FROM knowledge_chunks c WHERE c.document_id=d.id) AS chunk_count
       FROM knowledge_documents d WHERE d.kb_id=? AND d.project_id=? ORDER BY d.created_at DESC`,
    ).all(req.params.id, pid(req)) as Row[];
    res.json({ items: rows.map(docApi), total: rows.length });
  });

  router.post("/bases/:id/documents", async (req, res) => {
    const projectId = pid(req);
    const kb = db.prepare("SELECT * FROM knowledge_bases WHERE id=? AND project_id=?").get(req.params.id, projectId) as Row | undefined;
    if (!kb) { res.status(404).json({ error: "知识库不存在" }); return; }
    const title = String(req.body?.title || "").trim();
    if (!title) { res.status(400).json({ error: "文档标题必填" }); return; }
    const documentType = DOC_TYPES.includes(String(req.body?.documentType) as any) ? String(req.body.documentType) : "txt";
    let content = String(req.body?.content || "");
    const sourceUrl = String(req.body?.url || "").trim();
    // URL 类型：服务端抓取正文（失败则内容为空 → 后续标记 failed，不抛出）
    if (documentType === "url" && sourceUrl) {
      try {
        const fetched = await fetch(sourceUrl, { signal: AbortSignal.timeout(15000) });
        const raw = await fetched.text();
        content = raw.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<[^>]+>/g, " ").replace(/\s{3,}/g, "\n").trim();
      } catch { content = ""; }
    }

    const id = createId();
    db.prepare("INSERT INTO knowledge_documents (id, project_id, created_at, updated_at, kb_id, title, document_type, content, url, status, file_size, word_count) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(id, projectId, now(), now(), String(kb.id), title, documentType, content, sourceUrl, "pending", content.length, content.length);
    const doc = db.prepare("SELECT * FROM knowledge_documents WHERE id=?").get(id) as Row;
    let chunkCount = 0;
    try {
      chunkCount = rechunkDocument(db, projectId, doc, kb);
      if (!chunkCount) db.prepare("UPDATE knowledge_documents SET status='failed', error_message=?, updated_at=? WHERE id=?")
        .run("文档内容为空或无法解析", now(), id);
    } catch (err: any) {
      db.prepare("UPDATE knowledge_documents SET status='failed', error_message=?, updated_at=? WHERE id=?")
        .run(String(err?.message || err).slice(0, 300), now(), id);
    }
    res.status(201).json({ ...docApi(db.prepare("SELECT * FROM knowledge_documents WHERE id=?").get(id) as Row), chunkCount });
  });

  router.post("/documents/:id/rechunk", (req, res) => {
    const projectId = pid(req);
    const doc = db.prepare("SELECT * FROM knowledge_documents WHERE id=? AND project_id=?").get(req.params.id, projectId) as Row | undefined;
    if (!doc) { res.status(404).json({ error: "not found" }); return; }
    const kb = db.prepare("SELECT * FROM knowledge_bases WHERE id=?").get(String(doc.kb_id)) as Row | undefined;
    if (!kb) { res.status(404).json({ error: "所属知识库不存在" }); return; }
    res.json({ ok: true, chunkCount: rechunkDocument(db, projectId, doc, kb) });
  });

  router.delete("/documents/:id", (req, res) => {
    const projectId = pid(req);
    const id = req.params.id;
    db.prepare("DELETE FROM knowledge_chunks WHERE document_id=? AND project_id=?").run(id, projectId);
    const changes = db.prepare("DELETE FROM knowledge_documents WHERE id=? AND project_id=?").run(id, projectId).changes;
    if (!changes) { res.status(404).json({ error: "not found" }); return; }
    res.json({ ok: true });
  });

  return router;
}

/** BM25 检索 + 查询日志 子路由 */
function searchRoutes(db: DatabaseSync, pid: Pid): Router {
  const router = Router();
  router.post("/search", (req, res) => {
    const projectId = pid(req);
    const query = String(req.body?.query || "").trim();
    if (!query) { res.status(400).json({ error: "query 必填" }); return; }
    const topK = Math.min(Math.max(Number(req.body?.topK) || 5, 1), 50);
    const kbIds: string[] = Array.isArray(req.body?.kbIds) ? req.body.kbIds.map(String) : [];

    const startedAt = Date.now();
    const where = kbIds.length ? `c.project_id=? AND c.kb_id IN (${kbIds.map(() => "?").join(",")})` : "c.project_id=?";
    const params = kbIds.length ? [projectId, ...kbIds] : [projectId];
    const rows = db.prepare(
      `SELECT c.id, c.content, c.chunk_index AS chunkIndex, c.document_id AS documentId, d.title AS documentTitle
       FROM knowledge_chunks c LEFT JOIN knowledge_documents d ON d.id=c.document_id
       WHERE ${where}`,
    ).all(...params) as unknown as ChunkDoc[];
    const results = bm25Search(query, rows, topK);
    const retrievalTime = (Date.now() - startedAt) / 1000;
    const logId = createId();
    db.prepare("INSERT INTO knowledge_query_logs (id, project_id, created_at, updated_at, kb_id, query, retrieved_chunks, retrieval_time) VALUES (?,?,?,?,?,?,?,?)")
      .run(logId, projectId, now(), now(), kbIds[0] || "", query, JSON.stringify(results.map((r) => ({ chunkId: r.id, documentId: r.documentId, score: r.score }))), retrievalTime);
    res.json({
      query, results: results.map((r) => ({ ...r, snippet: r.content.slice(0, 400) })),
      total: results.length, retrievalTime, engine: "bm25",
    });
  });

  router.get("/query-logs", (req, res) => {
    const rows = db.prepare("SELECT * FROM knowledge_query_logs WHERE project_id=? ORDER BY created_at DESC LIMIT 100").all(pid(req)) as Row[];
    res.json({ items: rows.map((r) => ({
      id: String(r.id), kbId: String(r.kb_id || ""), query: String(r.query),
      retrievedChunks: (() => { try { return JSON.parse(String(r.retrieved_chunks || "[]")); } catch { return []; } })(),
      retrievalTime: Number(r.retrieval_time) || 0, createdAt: String(r.created_at || ""),
    })), total: rows.length });
  });

  return router;
}

export function createKnowledgeRouter(dbOverride?: DatabaseSync): Router {
  const router = Router();
  const db = dbOverride ?? getDb();
  const pid: Pid = (req) => String(req.query.projectId || req.body?.projectId || "");
  router.use(baseRoutes(db, pid));
  router.use(documentRoutes(db, pid));
  router.use(searchRoutes(db, pid));
  return router;
}
