/**
 * KbDocPicker — 从知识库选择文档并引入文本
 *
 * 供 AI 探索等场景复用：选知识库 → 选文档 → 预览内容 → 确认后回调 onInsert(title, content)
 * 文档全文经 listDocuments 接口直接返回（docApi 含 content），零后端改动。
 */
import { useEffect, useState } from "react";
import { BookOpen, ChevronDown, Loader2 } from "lucide-react";
import { knowledgeService } from "@/api/services";
import { toast } from "@/components/ui/Toast";
import Modal from "@/components/ui/Modal";
import { Button } from "@/components/ui/Form";
import type { KnowledgeBase, KnowledgeDocument } from "@/types/p3";

/** 引入正文的最大长度（超出截断，避免把需求描述撑爆） */
export const KB_INSERT_MAX_CHARS = 20000;

export default function KbDocPicker({ projectId, onInsert, disabled }: {
  projectId: string;
  onInsert: (title: string, content: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [bases, setBases] = useState<KnowledgeBase[]>([]);
  const [kbId, setKbId] = useState("");
  const [docs, setDocs] = useState<KnowledgeDocument[]>([]);
  const [docId, setDocId] = useState("");
  const [loading, setLoading] = useState(false);
  const [docsLoading, setDocsLoading] = useState(false);

  const openModal = async () => {
    setOpen(true);
    setLoading(true);
    const res = await knowledgeService.listBases(projectId);
    setLoading(false);
    if (!res.ok) { toast.error(res.error || "加载知识库失败"); return; }
    const items = (res.data.items || []).filter((b) => b.isActive !== false);
    setBases(items);
    setKbId(items[0]?.id || "");
    setDocs([]);
    setDocId("");
  };

  useEffect(() => {
    if (!open || !kbId) { setDocs([]); setDocId(""); return; }
    void (async () => {
      setDocsLoading(true);
      const res = await knowledgeService.listDocuments(projectId, kbId);
      setDocsLoading(false);
      if (!res.ok) { toast.error(res.error || "加载文档列表失败"); return; }
      setDocs(res.data.items || []);
      setDocId("");
    })();
  }, [open, kbId, projectId]);

  const selected = docs.find((d) => d.id === docId) || null;
  const preview = selected ? String(selected.content || "").slice(0, 300) : "";

  const confirm = () => {
    if (!selected) { toast.warning("请先选择文档"); return; }
    const content = String(selected.content || "").trim();
    if (!content) {
      toast.warning(`「${selected.title}」内容为空（可能是导入失败的扫描件或纯图片 PDF）`);
      return;
    }
    onInsert(selected.title, content);
    setOpen(false);
  };

  return (
    <>
      <button type="button" onClick={() => void openModal()} disabled={disabled}
        className="inline-flex h-7 items-center gap-1 rounded border border-border/60 bg-bg-elevated px-2 text-[11px] text-text-secondary transition-colors hover:border-accent/60 hover:text-accent disabled:opacity-40"
        title="从知识库选择文档，把正文追加到需求描述">
        <BookOpen className="h-3 w-3" /> 从知识库引入
      </button>

      <Modal open={open} title="从知识库引入文档" onClose={() => setOpen(false)}
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>取消</Button><Button onClick={confirm} disabled={!selected}>引入到需求描述</Button></>}>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="mb-1 text-xs font-medium text-text-secondary">知识库</div>
              <div className="relative">
                <select value={kbId} onChange={(e) => setKbId(e.target.value)} className="input w-full cursor-pointer appearance-none pr-8" aria-label="选择知识库">
                  <option value="">{loading ? "加载中…" : "请选择知识库"}</option>
                  {bases.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" />
              </div>
            </div>
            <div>
              <div className="mb-1 text-xs font-medium text-text-secondary">文档</div>
              <div className="relative">
                <select value={docId} onChange={(e) => setDocId(e.target.value)} disabled={!kbId || docsLoading} className="input w-full cursor-pointer appearance-none pr-8 disabled:opacity-50" aria-label="选择文档">
                  <option value="">{docsLoading ? "加载中…" : docs.length ? "请选择文档" : "该知识库暂无文档"}</option>
                  {docs.map((d) => <option key={d.id} value={d.id}>{d.title}（{d.documentType}{d.status === "completed" ? "" : ` · ${d.status}`}）</option>)}
                </select>
                {docsLoading ? <Loader2 className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-text-tertiary" />
                  : <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" />}
              </div>
            </div>
          </div>

          {selected && (
            <div className="rounded-lg border border-border/60 bg-bg-elevated/40 p-3">
              <div className="mb-1 flex items-center gap-2 text-xs">
                <span className="font-medium text-text">{selected.title}</span>
                <span className="rounded bg-bg-card px-1.5 py-0.5 text-[10px] text-text-tertiary">{selected.documentType}</span>
                <span className="text-[10px] text-text-tertiary">{String(selected.content || "").length} 字</span>
                {selected.status !== "completed" && <span className="text-[10px] text-warning">状态 {selected.status}</span>}
              </div>
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed text-text-secondary">{preview}{String(selected.content || "").length > 300 ? "\n…" : ""}</pre>
              {String(selected.content || "").length > KB_INSERT_MAX_CHARS && (
                <div className="mt-1.5 text-[10px] text-warning">文档超过 {KB_INSERT_MAX_CHARS} 字，引入时将截断前 {KB_INSERT_MAX_CHARS} 字</div>
              )}
            </div>
          )}

          {!selected && <p className="text-[11px] text-text-tertiary">选择文档后，其正文将作为「参考文档」追加到需求描述末尾（可在描述框中继续编辑）。</p>}
        </div>
      </Modal>
    </>
  );
}
