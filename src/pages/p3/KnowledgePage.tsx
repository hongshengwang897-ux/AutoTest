/**
 * 知识库页 — 知识库管理 + 文档入库（粘贴/URL 抓取/文件上传：Word/PDF/Markdown/TXT 等）+ BM25 检索问答
 * FIX-D11: 列表接口默认不返回 documents 的 content 全文（仅 ?include=content 时返回）——
 * 列表渲染不依赖全文；需要全文的「预览」按 id 单独拉取单个文档；检索结果用后端返回的 snippet 字段。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, Trash2, RefreshCw, Search, Database, Upload, FileText } from "lucide-react";
import { get } from "@/api/client";
import { API } from "@/api/endpoints";
import { knowledgeService } from "@/api/services";
import { confirmAction } from "@/components/ConfirmDialog";
import { toast } from "@/components/ui/Toast";
import Modal from "@/components/ui/Modal";
import DataTable, { Tag, TextAction, type Column } from "@/components/ui/DataTable";
import { Field, Button, PageHeader, TextInput, Select } from "@/components/ui/Form";
import type { KnowledgeBase, KnowledgeDocument, SearchHit } from "@/types/p3";

// FIX-D11: 预览全文按 id 拉取单个文档（带 include=content），不依赖列表返回的 content
async function fetchDocContentById(projectId: string, doc: KnowledgeDocument): Promise<KnowledgeDocument | null> {
  // 优先走单文档详情接口 GET /api/knowledge/documents/:id（后端主控实现，支持 include=content + projectId 校验）
  const single = await get<KnowledgeDocument>(API.knowledge.document(doc.id), { params: { projectId, include: "content" } });
  if (single.ok && single.data?.id) return single.data;
  // 兜底：单文档接口不可用时，走列表接口 include=content 后按 id 过滤
  const kbId = doc.kbId || "";
  if (!kbId) return null;
  const listed = await get<{ items: KnowledgeDocument[] }>(API.knowledge.documents(kbId), { params: { projectId, include: "content" } });
  if (!listed.ok) return null;
  return (listed.data.items || []).find((d) => d.id === doc.id) || null;
}

export default function KnowledgePage({ projectId }: { projectId: string }) {
  const [bases, setBases] = useState<KnowledgeBase[]>([]);
  const [selectedKb, setSelectedKb] = useState<KnowledgeBase | null>(null);
  const [docs, setDocs] = useState<KnowledgeDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [basesError, setBasesError] = useState("");
  const [docsLoading, setDocsLoading] = useState(false);
  const [docsError, setDocsError] = useState("");
  const [busyId, setBusyId] = useState<string>("");
  const basesRequestRef = useRef(0);
  const docsRequestRef = useRef(0);

  const [kbOpen, setKbOpen] = useState(false);
  const [kbName, setKbName] = useState(""); const [kbDesc, setKbDesc] = useState(""); const [kbChunk, setKbChunk] = useState(1000); const [kbOverlap, setKbOverlap] = useState(200);
  const [docOpen, setDocOpen] = useState(false);
  const [docTitle, setDocTitle] = useState(""); const [docType, setDocType] = useState("txt"); const [docContent, setDocContent] = useState(""); const [docUrl, setDocUrl] = useState("");
  // FIX-KB-UPLOAD-DIALOG：上传方式三选一（文件上传/文本内容/网页链接），与截图交互对齐
  const [uploadMode, setUploadMode] = useState<"file" | "text" | "url">("file");
  const [docFiles, setDocFiles] = useState<File[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  // 文件上传（Word/PDF/Excel/PPT/Markdown/TXT 等）
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const modalFileInputRef = useRef<HTMLInputElement>(null);

  const fileToBase64 = (file: File) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(new Error("读取文件失败"));
    reader.readAsDataURL(file);
  });

  const uploadFiles = async (files: File[] | FileList | null) => {
    const list = files ? Array.from(files) : [];
    if (!list.length) return;
    if (!selectedKb) { toast.warning("请先选择知识库"); return; }
    setUploading(true);
    let okCount = 0;
    let failCount = 0;
    try {
      for (const file of list) {
        if (file.size > 10 * 1024 * 1024) { toast.error(`${file.name}：超过 10MB 限制`); failCount += 1; continue; }
        try {
          const contentBase64 = await fileToBase64(file);
          const res = await knowledgeService.uploadDocument(projectId, selectedKb.id, { filename: file.name, contentBase64 });
          if (!res.ok) { toast.error(`${file.name}：${res.error || "上传失败"}`); failCount += 1; continue; }
          toast.success(`${file.name} 已入库（${res.data?.chunkCount ?? 0} 个分块，类型 ${res.data?.documentType}）`);
          okCount += 1;
        } catch (err: any) {
          toast.error(`${file.name}：${err?.message || "读取失败"}`);
          failCount += 1;
        }
      }
      void loadDocs(selectedKb);
      void loadBases();
      if (okCount && failCount) toast.info(`完成：成功 ${okCount} 个，失败 ${failCount} 个`);
      return okCount > 0;
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };
  const [query, setQuery] = useState(""); const [hits, setHits] = useState<SearchHit[]>([]); const [searching, setSearching] = useState(false);

  const loadBases = useCallback(async () => {
    const requestId = ++basesRequestRef.current;
    setLoading(true);
    setBasesError("");
    try {
      const res = await knowledgeService.listBases(projectId);
      if (requestId !== basesRequestRef.current) return;
      if (res.ok) {
        setBases(res.data.items || []);
      } else {
        setBases([]);
        setBasesError(res.error || "加载知识库失败");
        toast.error(res.error || "加载知识库失败");
      }
    } catch (err: unknown) {
      if (requestId !== basesRequestRef.current) return;
      const message = err instanceof Error ? err.message : "加载知识库失败";
      setBases([]);
      setBasesError(message);
      toast.error(message);
    } finally {
      if (requestId === basesRequestRef.current) setLoading(false);
    }
  }, [projectId]);

  const loadDocs = useCallback(async (kb: KnowledgeBase) => {
    const requestId = ++docsRequestRef.current;
    setDocsLoading(true);
    setDocsError("");
    try {
      const res = await knowledgeService.listDocuments(projectId, kb.id);
      if (requestId !== docsRequestRef.current) return;
      if (res.ok) {
        setDocs(res.data.items || []);
      } else {
        setDocs([]);
        setDocsError(res.error || "加载文档失败");
        toast.error(res.error || "加载文档失败");
      }
    } catch (err: unknown) {
      if (requestId !== docsRequestRef.current) return;
      const message = err instanceof Error ? err.message : "加载文档失败";
      setDocs([]);
      setDocsError(message);
      toast.error(message);
    } finally {
      if (requestId === docsRequestRef.current) setDocsLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    setSelectedKb(null);
    setDocs([]);
    setDocsError("");
    setHits([]);
    setQuery("");
    setBusyId("");
    void loadBases();
  }, [loadBases]);

  const createKb = async () => {
    if (!kbName.trim()) { toast.error("知识库名称必填"); return; }
    const res = await knowledgeService.createBase(projectId, { name: kbName, description: kbDesc, chunkSize: kbChunk, chunkOverlap: kbOverlap });
    if (!res.ok) { toast.error(res.error || "创建失败"); return; }
    toast.success("知识库已创建"); setKbOpen(false); setKbName(""); setKbDesc("");
    void loadBases();
  };

  const addDoc = async () => {
    if (!selectedKb) { toast.warning("请先选择知识库"); return; }
    // FIX-KB-UPLOAD-DIALOG：按上传方式分派（文件 → 走上传接口；文本/URL → 走原入库接口）
    if (uploadMode === "file") {
      if (!docFiles.length) { toast.error("请选择要上传的文件"); return; }
      setDocOpen(false);
      const ok = await uploadFiles(docFiles);
      if (ok) { setDocFiles([]); setDocTitle(""); }
      return;
    }
    if (!docTitle.trim()) { toast.error("文档标题必填"); return; }
    if (uploadMode === "url") { if (!docUrl.trim()) { toast.error("请填写 URL"); return; } }
    else if (!docContent.trim()) { toast.error("请粘贴文档内容"); return; }
    const type = uploadMode === "url" ? "url" : docType;
    const res = await knowledgeService.addDocument(projectId, selectedKb.id, { title: docTitle, content: docContent, documentType: type, url: docUrl });
    if (!res.ok) { toast.error(res.error || "入库失败"); return; }
    toast.success(`已入库并分块（${res.data.chunkCount} 块）`);
    setDocOpen(false); setDocTitle(""); setDocContent(""); setDocUrl(""); setDocFiles([]);
    void loadDocs(selectedKb); void loadBases();
  };

  /** 弹窗内文件选择（可多选）：标题留空时自动取第一个文件名 */
  const pickModalFiles = (files: FileList | null) => {
    const list = files ? Array.from(files) : [];
    setDocFiles(list);
    if (list.length && !docTitle.trim()) setDocTitle(list[0].name.replace(/\.[^.]+$/, ""));
  };

  const doSearch = async () => {
    if (!query.trim()) { toast.error("请输入检索问题"); return; }
    setSearching(true);
    const res = await knowledgeService.search(projectId, query, selectedKb ? [selectedKb.id] : undefined, 5);
    setSearching(false);
    if (!res.ok) { toast.error(res.error || "检索失败"); return; }
    setHits(res.data.results || []);
    if (!res.data.results?.length) toast.info("未检索到相关知识");
  };

  const doDeleteDoc = async (doc: KnowledgeDocument) => {
    if (!(await confirmAction({ title: "删除文档？", message: `将永久删除「${doc.title}」及其分块。`, confirmLabel: "确认删除" }))) return;
    const res = await knowledgeService.deleteDocument(projectId, doc.id);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("已删除");
    if (selectedKb) { void loadDocs(selectedKb); void loadBases(); }
  };

  const doRechunk = async (doc: KnowledgeDocument) => {
    if (!selectedKb || busyId) return;
    setBusyId(doc.id);
    try {
      const res = await knowledgeService.rechunk(projectId, doc.id);
      if (!res.ok) { toast.error(res.error || "分块失败"); return; }
      toast.success(`已分块（${res.data.chunkCount} 块）`);
      void loadDocs(selectedKb); void loadBases();
    } finally {
      setBusyId("");
    }
  };

  // FIX-D11: 文档预览——全文按 id 单独拉取，列表接口不再依赖 content 字段
  const [previewDoc, setPreviewDoc] = useState<KnowledgeDocument | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const openPreview = async (doc: KnowledgeDocument) => {
    setPreviewLoading(true);
    try {
      const fetched = await fetchDocContentById(projectId, doc);
      if (!fetched) { toast.error("加载文档内容失败"); return; }
      setPreviewDoc(fetched);
    } finally {
      setPreviewLoading(false);
    }
  };

  const docColumns: Column<KnowledgeDocument>[] = [
    { key: "title", title: "文档标题", render: (r) => <span className="font-medium text-text">{r.title}</span> },
    { key: "documentType", title: "类型", align: "center", render: (r) => <Tag color="blue">{r.documentType.toUpperCase()}</Tag> },
    { key: "status", title: "状态", align: "center", render: (r) => <Tag color={r.status === "completed" ? "green" : r.status === "failed" ? "red" : "blue"}>{r.status}</Tag> },
    { key: "chunkCount", title: "分块数", align: "center", render: (r) => r.chunkCount },
  ];

  return (
    <div className="space-y-4">
      <PageHeader title="知识库 / RAG" count={bases.length}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => setSearchOpen(true)}><Search className="w-3.5 h-3.5" /> 知识检索</Button>
            <Button variant="secondary" onClick={() => void loadBases()}><RefreshCw className="w-3.5 h-3.5" /></Button>
            <Button onClick={() => setKbOpen(true)}><Plus className="w-3.5 h-3.5" /> 新建知识库</Button>
          </div>
        } />

      {!selectedKb ? (
        basesError ? (
          <div className="rounded-lg border border-danger/30 bg-danger/5 p-8 text-center text-xs text-danger">
            <div>{basesError}</div>
            <Button variant="secondary" onClick={() => void loadBases()} className="mt-3 !py-1.5 !px-2.5">重试</Button>
          </div>
        ) : (
          <DataTable
            columns={[
              { key: "name", title: "知识库名称", render: (r) => <span className="font-medium text-text">{r.name}</span> },
              { key: "description", title: "描述", render: (r) => <span className="text-xs text-text-tertiary">{r.description || "—"}</span> },
              { key: "documentCount", title: "文档", align: "center" },
              { key: "chunkCount", title: "分块", align: "center" },
              { key: "chunkSize", title: "分块大小", align: "center", render: (r) => `${r.chunkSize}/${r.chunkOverlap}` },
              { key: "isActive", title: "启用", align: "center", render: (r) => <Tag color={r.isActive ? "green" : "gray"}>{r.isActive ? "启用" : "停用"}</Tag> },
            ]}
            rows={bases} loading={loading} emptyText="暂无知识库" emptyHint="点击「新建知识库」开始"
            onRowClick={(kb) => { setSelectedKb(kb); void loadDocs(kb); }}
            rowActions={(kb) => (
              <>
                <TextAction icon={<Database className="w-3.5 h-3.5" />} label="进入" onClick={() => { setSelectedKb(kb); void loadDocs(kb); }} />
                <TextAction icon={<Trash2 className="w-3.5 h-3.5" />} label="删除" danger onClick={() => void (async () => {
                  if (!(await confirmAction({ title: "删除知识库？", message: `将永久删除「${kb.name}」及全部文档。`, confirmLabel: "确认删除" }))) return;
                  const res = await knowledgeService.deleteBase(projectId, kb.id);
                  if (!res.ok) { toast.error(res.error || "删除失败"); return; }
                  toast.success("已删除"); void loadBases();
                })()} />
              </>
            )}
          />
        )
      ) : (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => { setSelectedKb(null); setDocs([]); setDocsError(""); }}>← 返回</Button>
            <span className="text-sm font-semibold text-text">{selectedKb.name}</span>
            <span className="text-xs text-text-tertiary">文档 {docs.length}</span>
            <div className="ml-auto flex gap-2">
              <Button variant="secondary" onClick={() => setSearchOpen(true)}><Search className="w-3.5 h-3.5" /> 检索</Button>
              <input ref={fileInputRef} type="file" accept=".md,.markdown,.txt,.csv,.json,.html,.htm,.docx,.xlsx,.pptx,.pdf" multiple className="hidden"
                onChange={(e) => { void uploadFiles(e.target.files); }} />
              <Button variant="secondary" onClick={() => fileInputRef.current?.click()} loading={uploading} title="支持 Word(.docx)/Excel(.xlsx)/PPT(.pptx)/PDF/Markdown/TXT/HTML/CSV/JSON，单个 ≤10MB，可多选">
                <Upload className="w-3.5 h-3.5" /> 上传文档
              </Button>
              <Button onClick={() => setDocOpen(true)}><Plus className="w-3.5 h-3.5" /> 添加文档</Button>
            </div>
          </div>
          {docsError ? (
            <div className="rounded-lg border border-danger/30 bg-danger/5 p-8 text-center text-xs text-danger">
              <div>{docsError}</div>
              <Button variant="secondary" onClick={() => void loadDocs(selectedKb)} className="mt-3 !py-1.5 !px-2.5">重试</Button>
            </div>
          ) : (
            <DataTable columns={docColumns} rows={docs} loading={docsLoading} emptyText="暂无文档" emptyHint="点击「添加文档」粘贴文本或抓取 URL"
              rowActions={(doc) => (
                <>
                  {/* FIX-D11: 预览按 id 拉取全文，不读列表返回的 content */}
                  <TextAction icon={<FileText className="w-3.5 h-3.5" />} label="预览" onClick={() => void openPreview(doc)} />
                  <TextAction label="重新分块" onClick={() => void doRechunk(doc)} />
                  <TextAction icon={<Trash2 className="w-3.5 h-3.5" />} label="删除" danger onClick={() => void doDeleteDoc(doc)} />
                </>
              )} />
          )}
        </div>
      )}

      {/* 新建知识库 */}
      <Modal open={kbOpen} title="新建知识库" onClose={() => setKbOpen(false)}
        footer={<><Button variant="secondary" onClick={() => setKbOpen(false)}>取消</Button><Button onClick={() => void createKb()}>创建</Button></>}>
        <div className="space-y-3">
          <Field label="知识库名称"><TextInput value={kbName} onChange={(e) => setKbName(e.target.value)} placeholder="如：产品文档库" /></Field>
          <Field label="描述"><TextInput value={kbDesc} onChange={(e) => setKbDesc(e.target.value)} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="分块大小"><TextInput type="number" value={kbChunk} onChange={(e) => setKbChunk(Number(e.target.value))} /></Field>
            <Field label="分块重叠"><TextInput type="number" value={kbOverlap} onChange={(e) => setKbOverlap(Number(e.target.value))} /></Field>
          </div>
        </div>
      </Modal>

      {/* FIX-KB-UPLOAD-DIALOG：添加文档（三选一：文件上传/文本内容/网页链接） */}
      <Modal open={docOpen} title="上传文档" onClose={() => { setDocOpen(false); setDocFiles([]); }} width="max-w-xl"
        footer={<><Button variant="secondary" onClick={() => { setDocOpen(false); setDocFiles([]); }}>取消</Button><Button onClick={() => void addDoc()} loading={uploading}>确定</Button></>}>
        <div className="space-y-4">
          <Field label="上传方式">
            <div className="flex items-center gap-5 text-sm">
              {([
                { key: "file", label: "文件上传" },
                { key: "text", label: "文本内容" },
                { key: "url", label: "网页链接" },
              ] as const).map((m) => (
                <label key={m.key} className="flex cursor-pointer items-center gap-1.5 select-none">
                  <input type="radio" name="upload-mode" className="accent-accent" checked={uploadMode === m.key}
                    onChange={() => setUploadMode(m.key)} />
                  <span>{m.label}</span>
                </label>
              ))}
            </div>
          </Field>

          <Field label={uploadMode === "file" ? "文档标题（选文件后自动填充，可修改）" : "文档标题"} required={uploadMode !== "file"}>
            <TextInput value={docTitle} onChange={(e) => setDocTitle(e.target.value)} placeholder="请输入文档标题" />
          </Field>

          {uploadMode === "file" && (
            <Field label="选择文件">
              <input ref={modalFileInputRef} type="file" multiple className="hidden"
                accept=".md,.markdown,.txt,.csv,.json,.html,.htm,.docx,.xlsx,.pptx,.pdf"
                onChange={(e) => pickModalFiles(e.target.files)} />
              <button type="button"
                className="flex w-full flex-col items-center gap-1.5 rounded-lg border-2 border-dashed border-accent/50 bg-accent/5 px-4 py-6 text-center transition-colors hover:bg-accent/10"
                onClick={() => modalFileInputRef.current?.click()}>
                <Upload className="w-4 h-4 text-text-tertiary" />
                <span className="text-sm text-text">
                  {docFiles.length ? `已选择 ${docFiles.length} 个文件：${docFiles.map((f) => f.name).join("、").slice(0, 60)}` : "点击选择文件"}
                </span>
                <span className="text-xs text-text-tertiary">支持 PDF、Word(.docx)、Excel(.xlsx)、PPT(.pptx)、文本、Markdown、HTML、CSV、JSON 格式，单个 ≤10MB，可多选</span>
              </button>
            </Field>
          )}

          {uploadMode === "text" && (
            <>
              <Field label="内容格式">
                <Select value={docType} onChange={(e) => setDocType(e.target.value)}>
                  <option value="txt">纯文本</option><option value="md">Markdown</option>
                </Select>
              </Field>
              <Field label="文档内容">
                <textarea value={docContent} onChange={(e) => setDocContent(e.target.value)} rows={8} className="input w-full font-mono text-xs" placeholder="粘贴文档内容…" />
              </Field>
            </>
          )}

          {uploadMode === "url" && (
            <Field label="网页 URL">
              <TextInput value={docUrl} onChange={(e) => setDocUrl(e.target.value)} placeholder="https://…（服务端将抓取正文并做公网地址校验）" />
            </Field>
          )}
        </div>
      </Modal>

      {/* FIX-D11: 文档预览弹窗——全文来自按 id 拉取的单文档接口 */}
      <Modal open={!!previewDoc} title={`文档预览：${previewDoc?.title || ""}`} onClose={() => setPreviewDoc(null)} width="max-w-3xl">
        <div className="space-y-3">
          <div className="text-xs text-text-tertiary">
            {previewDoc ? `${previewDoc.documentType.toUpperCase()} · ${previewDoc.wordCount} 字 · ${previewDoc.chunkCount} 块` : ""}
          </div>
          <textarea readOnly value={previewDoc?.content || ""} rows={14} className="input w-full font-mono text-xs" placeholder="（无内容）" />
        </div>
      </Modal>

      {/* 知识检索 */}
      <Modal open={searchOpen} title="知识检索（BM25）" onClose={() => setSearchOpen(false)} width="max-w-2xl">
        <div className="space-y-3">
          <div className="flex gap-2">
            <TextInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="输入检索问题…" onKeyDown={(e) => e.key === "Enter" && void doSearch()} />
            <Button onClick={() => void doSearch()} loading={searching}>检索</Button>
          </div>
          <div className="space-y-2">
            {hits.map((h) => (
              <div key={h.id} className="rounded-lg border border-border/60 bg-bg-elevated/40 p-3">
                <div className="mb-1 flex items-center gap-2 text-xs">
                  <Tag color="blue">{h.documentTitle || "未知文档"}</Tag>
                  <span className="text-text-tertiary">相关度 {h.score}</span>
                </div>
                {/* FIX-D11: 检索结果只使用后端返回的 snippet 摘要字段，不假设 content 存在 */}
                <div className="whitespace-pre-wrap text-xs text-text-secondary">{h.snippet || "（无摘要）"}</div>
              </div>
            ))}
            {!hits.length && <div className="py-6 text-center text-xs text-text-tertiary">输入问题开始检索</div>}
          </div>
        </div>
      </Modal>
    </div>
  );
}
