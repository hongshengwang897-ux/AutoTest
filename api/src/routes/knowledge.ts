/**
 * 知识库 / RAG — 知识库、文档、分块与 BM25 检索（对齐 WHartTest knowledge app）
 *
 * 本地化说明：WHartTest 用 Dense+BM25 混合检索 + RRF 融合 + Reranker 精排；
 * 本地无向量数据库依赖，实现其中的 BM25 稀疏通路（knowledge/bm25.ts），
 * knowledge_chunks.vector_id 字段保留，配置 embedding 服务后可升级为混合检索。
 */
import { Router } from "express";
import type { DatabaseSync } from "node:sqlite";
import { createRequire } from "node:module";
import { getDb } from "../data/db.js";
import { createId, now } from "../data/db-util.js";
import { bm25Search, chunkText, type ChunkDoc } from "../autotest/bm25.js";
import { isPrivateTarget, assertPublicHttpUrl as assertPublicHttpUrlDns } from "../url-guard.js"; // FIX-P1-SSRF
import AdmZip from "adm-zip";

type Row = Record<string, any>;
type Pid = (req: any) => string;

// pdf-parse 主入口在非 CLI 环境会误触发调试脚本，直接引用其解析器子路径
const require = createRequire(import.meta.url);
const parsePdfText = require("pdf-parse/lib/pdf-parse.js") as (buf: Buffer, opts?: any) => Promise<{ text: string }>;

const DOC_TYPES = ["txt", "md", "csv", "json", "html", "docx", "pdf", "url"] as const;

/** 上传文件大小上限（base64 前的原始字节数） */
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
// FIX-KB-UPLOAD：补齐 Excel(.xlsx)/PPT(.pptx) 解析（弹窗宣称支持 Excel/PPT，此前白名单没有——用户按引导上传必报错）
const UPLOAD_EXTS = ["md", "markdown", "txt", "csv", "json", "html", "htm", "docx", "xlsx", "pptx", "pdf"] as const;

function decodeEntities(s: string): string {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
}

/** XML 数字/命名实体解码（xlsx/pptx 提取的文本需要） */
function decodeXmlEntities(s: string): string {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&");
}

/** docx 即 zip：抽取 word/document.xml 文本（段落换行、去标签、实体解码） */
function extractDocxText(buf: Buffer): string {
  const zip = new AdmZip(buf);
  const entry = zip.getEntry("word/document.xml");
  if (!entry) throw new Error("docx 中未找到 word/document.xml（可能不是有效的 Word 文档）");
  const xml = entry.getData().toString("utf8");
  return decodeEntities(
    xml
      .replace(/<w:tab[^>]*\/>/g, "\t")
      .replace(/<w:br[^>]*\/>/g, "\n")
      .replace(/<\/w:p>/g, "\n")
      .replace(/<[^>]+>/g, "")
  ).replace(/\n{3,}/g, "\n\n").trim();
}

/** xlsx 即 zip：sharedStrings 字符串表 + 各 worksheet 按行提取（行内 tab、行间换行、多 sheet 空行分隔） */
function extractXlsxText(buf: Buffer): string {
  const zip = new AdmZip(buf);
  const shared: string[] = [];
  const ssEntry = zip.getEntry("xl/sharedStrings.xml");
  if (ssEntry) {
    const xml = ssEntry.getData().toString("utf8");
    for (const m of xml.matchAll(/<si[^>]*>([\s\S]*?)<\/si>/g)) {
      const texts = [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]);
      shared.push(decodeXmlEntities(texts.join("")));
    }
  }
  const sheetEntries = zip.getEntries()
    .filter((e) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(e.entryName))
    .sort((a, b) => {
      const na = Number(a.entryName.match(/(\d+)/)?.[1] || 0);
      const nb = Number(b.entryName.match(/(\d+)/)?.[1] || 0);
      return na - nb;
    });
  if (!sheetEntries.length) throw new Error("xlsx 中未找到工作表（xl/worksheets/sheetN.xml），可能不是有效的 Excel 文档");
  const parts: string[] = [];
  sheetEntries.forEach((entry, idx) => {
    const xml = entry.getData().toString("utf8");
    const lines: string[] = [];
    for (const rowM of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells: string[] = [];
      for (const cellM of rowM[1].matchAll(/<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = cellM[1] || "";
        const body = cellM[2] || "";
        const vM = body.match(/<v>([\s\S]*?)<\/v>/);
        const inlineM = body.match(/<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>/);
        let value = "";
        if (/t="s"/.test(attrs) && vM) value = shared[Number(vM[1])] ?? "";
        else if (inlineM) value = inlineM[1];
        else if (vM) value = vM[1];
        const trimmed = decodeXmlEntities(value).trim();
        if (trimmed) cells.push(trimmed);
      }
      if (cells.length) lines.push(cells.join("\t"));
    }
    if (lines.length) parts.push((sheetEntries.length > 1 ? `--- Sheet${idx + 1} ---\n` : "") + lines.join("\n"));
  });
  return parts.join("\n\n").trim();
}

/** pptx 即 zip：按编号排序的 slideN.xml 提取 <a:t> 文本（幻灯片间空行分隔） */
function extractPptxText(buf: Buffer): string {
  const zip = new AdmZip(buf);
  const slideEntries = zip.getEntries()
    .filter((e) => /^ppt\/slides\/slide\d+\.xml$/i.test(e.entryName))
    .sort((a, b) => {
      const na = Number(a.entryName.match(/(\d+)/)?.[1] || 0);
      const nb = Number(b.entryName.match(/(\d+)/)?.[1] || 0);
      return na - nb;
    });
  if (!slideEntries.length) throw new Error("pptx 中未找到幻灯片（ppt/slides/slideN.xml），可能不是有效的 PPT 文档");
  const parts: string[] = [];
  slideEntries.forEach((entry, idx) => {
    const xml = entry.getData().toString("utf8");
    const texts = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((m) => decodeXmlEntities(m[1]).trim()).filter(Boolean);
    if (texts.length) parts.push(`--- 幻灯片 ${idx + 1} ---\n` + texts.join("\n"));
  });
  return parts.join("\n\n").trim();
}

async function extractPdfText(buf: Buffer): Promise<string> {
  const out = await parsePdfText(buf);
  return String(out?.text || "").replace(/\s{3,}/g, "\n").trim();
}

/** 按扩展名解析上传文件 → { documentType, content }；解析失败抛错（由路由标记 failed） */
async function extractUploadText(filename: string, buf: Buffer): Promise<{ documentType: string; content: string }> {
  // ext 用 string 而非白名单字面量类型：旧版 Office 扩展名（doc/xls/ppt）不在白名单内，需要给出「另存为新格式」的友好提示
  const ext = (filename.split(".").pop() || "").toLowerCase();
  if (!UPLOAD_EXTS.includes(ext as (typeof UPLOAD_EXTS)[number])) {
    // FIX-KB-UPLOAD：旧版 Office 二进制格式（OLE）无法纯 JS 可靠解析，给「另存为新格式」的可执行建议
    if (ext === "doc" || ext === "xls" || ext === "ppt") {
      throw new Error(`暂不支持旧版 Office 格式 .${ext}，请先用 Office/WPS 另存为 .docx/.xlsx/.pptx 后上传`);
    }
    throw new Error(`不支持的文件类型：.${ext}（支持 pdf/docx/xlsx/pptx/md/txt/csv/json/html）`);
  }
  let content = "";
  if (ext === "docx") content = extractDocxText(buf);
  else if (ext === "xlsx") content = extractXlsxText(buf);
  else if (ext === "pptx") content = extractPptxText(buf);
  else if (ext === "pdf") content = await extractPdfText(buf);
  else {
    let text = buf.toString("utf8").replace(/^\uFEFF/, "");
    if (ext === "html" || ext === "htm") {
      text = text.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<[^>]+>/g, " ").replace(/\s{3,}/g, "\n").trim();
    }
    content = text;
  }
  const docType = ext === "markdown" ? "md" : ext === "htm" ? "html" : ext;
  return { documentType: docType, content: content.trim() };
}

/** URL 抓取的响应体上限（防超大响应撑爆内存） */
const MAX_FETCH_BYTES = 2 * 1024 * 1024;

/**
 * 校验抓取目标为公网 http/https，拒绝内网/环回/链路本地地址（防 SSRF）。
 * FIX-P1-SSRF：改用共享 url-guard（覆盖十进制/十六进制 IP、IPv6 映射、DNS 解析到内网等绕过手法），
 * 并在抓取时禁止跟随重定向（防「公网 302 → 内网」跳板）。
 */
function assertPublicHttpUrl(u: string): URL {
  const url = new URL(u); // 格式非法会抛错，由调用方 catch
  const reason = isPrivateTarget(u);
  if (reason) throw new Error(reason);
  return url;
}

/** URL 抓取正文（SSRF 校验 + 去脚本/样式/标签）；失败返回空字符串（由调用方标记 failed，不抛出） */
async function fetchUrlContent(sourceUrl: string): Promise<string> {
  try {
    assertPublicHttpUrl(sourceUrl);
    // FIX-P1-SSRF：DNS 解析级校验 + 禁止跟随重定向（防解析重绑定 / 302 跳板）
    await assertPublicHttpUrlDns(sourceUrl, "抓取地址");
    const fetched = await fetch(sourceUrl, { signal: AbortSignal.timeout(15000), redirect: "error" });
    if (!fetched.ok) throw new Error(`HTTP ${fetched.status}`);
    const raw = await fetched.text();
    // 响应体上限（text() 已读入内存，此处再截断，防超大响应）
    const capped = raw.length > MAX_FETCH_BYTES ? raw.slice(0, MAX_FETCH_BYTES) : raw;
    return capped.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<[^>]+>/g, " ").replace(/\s{3,}/g, "\n").trim();
  } catch { return ""; }
}

/** 文档落库 + 分块 + 空内容标记失败；返回响应 payload（documents POST 与 upload 共用） */
function ingestAndChunk(db: DatabaseSync, projectId: string, kb: Row,
  doc: { title: string; documentType: string; content: string; url?: string; fileSize?: number }, emptyHint: string): Row {
  const id = createId();
  const size = doc.fileSize ?? doc.content.length;
  db.prepare("INSERT INTO knowledge_documents (id, project_id, created_at, updated_at, kb_id, title, document_type, content, url, status, file_size, word_count) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(id, projectId, now(), now(), String(kb.id), doc.title.slice(0, 120), doc.documentType, doc.content, doc.url || "", "pending", size, doc.content.length);
  const fresh = db.prepare("SELECT * FROM knowledge_documents WHERE id=?").get(id) as Row;
  let chunkCount = 0;
  try {
    chunkCount = rechunkDocument(db, projectId, fresh, kb);
    if (!chunkCount) db.prepare("UPDATE knowledge_documents SET status='failed', error_message=?, updated_at=? WHERE id=?")
      .run(emptyHint, now(), id);
  } catch (err: any) {
    db.prepare("UPDATE knowledge_documents SET status='failed', error_message=?, updated_at=? WHERE id=?")
      .run(String(err?.message || err).slice(0, 300), now(), id);
  }
  return { ...docApi(db.prepare("SELECT * FROM knowledge_documents WHERE id=?").get(id) as Row), chunkCount };
}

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

/** 重新分块一个文档（删除旧块 → 切块 → 写入），整体在事务内保证一致性 */
export function rechunkDocument(db: DatabaseSync, projectId: string, document: Row, kb: Row): number {
  const content = String(document.content || "");
  // 钳制 overlap < size：overlap ≥ size 会使 chunkText 步长退化到 1，产生 O(n) 近重复块
  const chunkSize = Math.max(200, Number(kb.chunk_size) || 1000);
  const chunkOverlap = Math.min(Math.max(0, Number(kb.chunk_overlap) || 0), Math.floor(chunkSize / 2));
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM knowledge_chunks WHERE document_id=?").run(String(document.id));
    if (!content.trim()) {
      db.prepare("UPDATE knowledge_documents SET status='completed', word_count=0, chunk_count=0, error_message='', updated_at=? WHERE id=?").run(now(), String(document.id));
      db.exec("COMMIT");
      return 0;
    }
    const pieces = chunkText(content, chunkSize, chunkOverlap);
    const insert = db.prepare("INSERT INTO knowledge_chunks (id, project_id, created_at, updated_at, document_id, kb_id, chunk_index, content, start_index, end_index) VALUES (?,?,?,?,?,?,?,?,?,?)");
    pieces.forEach((p, i) => {
      insert.run(createId(), projectId, now(), now(), String(document.id), String(kb.id), i, p.content, p.startIndex, p.endIndex);
    });
    db.prepare("UPDATE knowledge_documents SET status='completed', word_count=?, chunk_count=?, error_message='', updated_at=? WHERE id=?")
      .run(content.length, pieces.length, now(), String(document.id));
    db.exec("COMMIT");
    return pieces.length;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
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
    // FIX-P1-LIST：列表默认不返回 content 全文（此前每个文档全文一起返回，100 篇 1MB 文档列表响应 >100MB）；
    // 需要全文时显式传 ?include=content（详情/预览场景）
    const includeContent = String(req.query.include || "") === "content";
    const rows = db.prepare(
      `SELECT ${includeContent ? "d.*" : "d.id, d.project_id, d.created_at, d.updated_at, d.kb_id, d.title, d.document_type, d.url, d.status, d.file_size, d.word_count, d.error_message"},
              (SELECT COUNT(*) FROM knowledge_chunks c WHERE c.document_id=d.id) AS chunk_count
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
    // URL 类型：服务端抓取正文（先做 SSRF 公网校验；失败则内容为空 → 后续标记 failed，不抛出）
    if (documentType === "url" && sourceUrl) content = await fetchUrlContent(sourceUrl);

    res.status(201).json(ingestAndChunk(db, projectId, kb, { title, documentType, content, url: sourceUrl }, "文档内容为空或无法解析"));
  });

  // FIX-P1-LIST：单文档详情（配合列表不返回全文的契约）——
  // 默认不返回 content 全文；需要全文时显式 ?include=content
  router.get("/documents/:id", (req, res) => {
    const doc = db.prepare("SELECT * FROM knowledge_documents WHERE id=? AND project_id=?")
      .get(req.params.id, pid(req)) as Row | undefined;
    if (!doc) { res.status(404).json({ error: "文档不存在" }); return; }
    const includeContent = String(req.query.include || "") === "content";
    const payload = docApi(doc);
    if (!includeContent) payload.content = "";
    res.json(payload);
  });

  router.post("/documents/:id/rechunk", (req, res) => {    const projectId = pid(req);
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

/** 文档上传 子路由：前端读文件 → base64 JSON 上传（免 multipart）；按扩展名解析（docx=zip 抽取 / pdf 解析 / 文本直读），入库走同一分块管线 */
function uploadRoutes(db: DatabaseSync, pid: Pid): Router {
  const router = Router();
  router.post("/bases/:id/documents/upload", async (req, res) => {
    const projectId = pid(req);
    const kb = db.prepare("SELECT * FROM knowledge_bases WHERE id=? AND project_id=?").get(req.params.id, projectId) as Row | undefined;
    if (!kb) { res.status(404).json({ error: "知识库不存在" }); return; }
    const filename = String(req.body?.filename || "").trim();
    const base64 = String(req.body?.contentBase64 || "").trim();
    if (!filename) { res.status(400).json({ error: "缺少文件名" }); return; }
    if (!base64) { res.status(400).json({ error: "缺少文件内容" }); return; }
    const buf = Buffer.from(base64, "base64");
    if (!buf.length) { res.status(400).json({ error: "文件内容为空" }); return; }
    if (buf.length > MAX_UPLOAD_BYTES) { res.status(400).json({ error: `文件超过 ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)}MB 限制` }); return; }

    const title = filename.replace(/\.[^.]+$/, "").trim() || filename;
    let parsed: { documentType: string; content: string };
    try {
      parsed = await extractUploadText(filename, buf);
    } catch (err: any) {
      res.status(400).json({ error: String(err?.message || err) });
      return;
    }
    res.status(201).json(ingestAndChunk(db, projectId, kb,
      { title, documentType: parsed.documentType, content: parsed.content, fileSize: buf.length },
      "文档内容为空或无法解析（可能是扫描版 PDF 或纯图片文档）"));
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
  router.use(uploadRoutes(db, pid));
  router.use(searchRoutes(db, pid));
  return router;
}
