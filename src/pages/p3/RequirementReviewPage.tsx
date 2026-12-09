/**
 * 需求评审页 — 需求文档列表 + 新建（粘贴文本/Markdown）+ AI 拆分 + 六维评审 + 报告详情
 * 六维：完整性/清晰度/一致性/可测性/可行性/逻辑性（0-100），问题按优先级列出可勾选解决。
 */
import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2, RefreshCw, Sparkles, FileText, ArrowLeft } from "lucide-react";
import { requirementReviewService } from "@/api/services";
import { confirmAction } from "@/components/ConfirmDialog";
import { toast } from "@/components/ui/Toast";
import Modal from "@/components/ui/Modal";
import DataTable, { Tag, TextAction, type Column } from "@/components/ui/DataTable";
import { Field, Button, PageHeader, TextInput } from "@/components/ui/Form";
import type { RequirementDocument, ReviewReport, ReviewIssue } from "@/types/p3";

const STATUS_LABEL: Record<string, string> = {
  uploaded: "已上传", processing: "处理中", module_split: "已拆分", user_reviewing: "用户调整中",
  ready_for_review: "待评审", reviewing: "评审中", review_completed: "评审完成", failed: "失败",
};
const STATUS_COLOR: Record<string, "blue" | "green" | "orange" | "gray" | "red"> = {
  uploaded: "gray", processing: "blue", module_split: "blue", user_reviewing: "orange",
  ready_for_review: "orange", reviewing: "blue", review_completed: "green", failed: "red",
};
const DIMS: Array<{ key: keyof ReviewReport["scores"]; label: string }> = [
  { key: "completeness", label: "完整性" }, { key: "clarity", label: "清晰度" },
  { key: "consistency", label: "一致性" }, { key: "testability", label: "可测性" },
  { key: "feasibility", label: "可行性" }, { key: "logic", label: "逻辑性" },
];
const ISSUE_TYPE_LABEL: Record<string, string> = {
  specification: "规范性", clarity: "清晰度", completeness: "完整性",
  consistency: "一致性", feasibility: "可行性", logic: "逻辑性",
};
const PRIORITY_COLOR: Record<string, "red" | "orange" | "blue"> = { high: "red", medium: "orange", low: "blue" };
// FIX-D10: 评审/拆分的截断阈值（沿用后端 requirement-review.ts：评审提示词取前 12000 字、拆分提示词取前 15000 字），
// 前端按字符数计算，超阈值时在提交按钮旁提示
const REVIEW_TRUNCATE_CHARS = 12000;
const SPLIT_TRUNCATE_CHARS = 15000;

export default function RequirementReviewPage({ projectId }: { projectId: string }) {
  const [docs, setDocs] = useState<RequirementDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState(""); const [content, setContent] = useState(""); const [saving, setSaving] = useState(false);
  const [detail, setDetail] = useState<RequirementDocument | null>(null);
  const [report, setReport] = useState<ReviewReport | null>(null);
  const [polling, setPolling] = useState(false);
  const [busyId, setBusyId] = useState<string>("");

  const load = useCallback(async () => {
    setLoading(true);
    const res = await requirementReviewService.list(projectId);
    if (res.ok) setDocs(res.data.items || []); else toast.error(res.error || "加载失败");
    setLoading(false);
  }, [projectId]);

  useEffect(() => { void load(); }, [load]);

  // 评审中轮询报告进度
  useEffect(() => {
    if (!report || !["in_progress", "pending"].includes(report.status)) { setPolling(false); return; }
    setPolling(true);
    const t = setInterval(async () => {
      const r = await requirementReviewService.report(report.id);
      if (r.ok) setReport(r.data);
    }, 2000);
    return () => clearInterval(t);
  }, [report?.id, report?.status]);

  const create = async () => {
    if (!title.trim() || !content.trim()) { toast.error("请填写标题与需求内容"); return; }
    setSaving(true);
    const res = await requirementReviewService.create(projectId, { title, content });
    setSaving(false);
    if (!res.ok) { toast.error(res.error || "创建失败"); return; }
    toast.success("需求文档已创建");
    setCreateOpen(false); setTitle(""); setContent("");
    void load();
  };

  const doSplit = async (doc: RequirementDocument) => {
    if (busyId) return;
    setBusyId(doc.id);
    try {
      toast.info("AI 正在拆分模块…");
      const res = await requirementReviewService.split(doc.id, projectId);
      if (!res.ok) { toast.error(res.error || "拆分失败"); return; }
      toast.success(`已拆分 ${res.data.count} 个模块`);
      void load();
    } finally {
      setBusyId("");
    }
  };

  const doReview = async (doc: RequirementDocument) => {
    if (busyId) return;
    setBusyId(doc.id);
    try {
      const res = await requirementReviewService.review(doc.id, projectId);
      if (!res.ok) { toast.error(res.error || "提交评审失败"); return; }
      toast.success("已提交六维评审");
      const r = await requirementReviewService.report(res.data.reportId);
      if (r.ok) setReport(r.data);
      void load();
    } finally {
      setBusyId("");
    }
  };

  // FIX-D10: 详情与评审报告状态拆分——openDetail 只设置 detail，不再写入 report，
  // 避免「详情」弹窗被报告视图（早返回渲染）永久遮蔽；报告视图仅由「六维评审」入口打开
  const openDetail = async (doc: RequirementDocument) => {
    const res = await requirementReviewService.get(doc.id, projectId);
    if (!res.ok) { toast.error(res.error || "加载失败"); return; }
    setDetail(res.data);
  };

  const doDelete = async (doc: RequirementDocument) => {
    if (!(await confirmAction({ title: "删除需求文档？", message: `将永久删除「${doc.title}」及其评审记录。`, confirmLabel: "确认删除" }))) return;
    const res = await requirementReviewService.remove(doc.id, projectId);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("已删除"); void load();
  };

  const resolveIssue = async (issue: ReviewIssue, resolved: boolean) => {
    const res = await requirementReviewService.resolveIssue(issue.id, resolved);
    if (!res.ok) { toast.error(res.error || "操作失败"); return; }
    if (report) { const rr = await requirementReviewService.report(report.id); if (rr.ok) setReport(rr.data); }
  };

  const columns: Column<RequirementDocument>[] = [
    { key: "title", title: "文档标题", render: (r) => <span className="font-medium text-text">{r.title}</span> },
    { key: "status", title: "状态", align: "center", render: (r) => <Tag color={STATUS_COLOR[r.status] || "gray"}>{STATUS_LABEL[r.status] || r.status}</Tag> },
    { key: "wordCount", title: "字数", align: "center", render: (r) => r.wordCount },
    { key: "createdAt", title: "创建时间", render: (r) => <span className="text-xs text-text-tertiary">{r.createdAt.slice(0, 16).replace("T", " ")}</span> },
  ];

  // FIX-D10: 详情弹窗独立于报告视图渲染（两个分支都挂载），打开时不受 report 状态影响
  const detailModal = detail && (
    <Modal open title={`需求详情：${detail.title}`} onClose={() => setDetail(null)} width="max-w-3xl">
      <div className="space-y-3">
        <div className="text-xs text-text-tertiary">模块拆分（{detail.modules?.length || 0}）</div>
        {(detail.modules || []).map((m) => (
          <div key={m.id} className="rounded-lg border border-border/60 bg-bg-elevated/40 p-3">
            <div className="text-sm font-medium text-text">{m.title}</div>
            <div className="mt-1 whitespace-pre-wrap text-xs text-text-secondary">{m.content.slice(0, 500)}</div>
          </div>
        ))}
        {!detail.modules?.length && <div className="text-xs text-text-tertiary">尚未拆分模块，可在列表点「拆分」</div>}
        <Field label="需求全文预览"><textarea readOnly value={detail.content} rows={8} className="input w-full font-mono text-xs" /></Field>
      </div>
    </Modal>
  );

  // ── 报告详情视图 ──
  if (report) {
    return (
      <div className="space-y-4">
        <PageHeader title="评审报告" count={report.issues.length}
          actions={<Button variant="secondary" onClick={() => setReport(null)}><ArrowLeft className="w-3.5 h-3.5" /> 返回</Button>} />
        <div className="rounded-xl border border-border bg-bg-card p-4">
          <div className="mb-3 flex items-center gap-2">
            <Tag color={report.status === "completed" ? "green" : report.status === "failed" ? "red" : "blue"}>{report.status === "completed" ? "评审完成" : report.currentStep || "评审中"}</Tag>
            <span className="text-xs text-text-tertiary">总分评级：{report.overallRating || "—"}</span>
          </div>
          {report.status === "failed" && <div className="mb-3 rounded bg-red/10 p-2 text-xs text-red">{report.errorMessage}</div>}
          <div className="grid grid-cols-6 gap-3">
            {DIMS.map((d) => {
              const score = report.scores[d.key];
              const color = score == null ? "text-text-tertiary" : score >= 80 ? "text-green" : score >= 60 ? "text-orange" : "text-red";
              return (
                <div key={d.key} className="rounded-lg border border-border/60 bg-bg-elevated/40 p-3 text-center">
                  <div className="text-xs text-text-tertiary">{d.label}</div>
                  <div className={`mt-1 text-2xl font-bold ${color}`}>{score ?? "—"}</div>
                </div>
              );
            })}
          </div>
          {report.summary && <div className="mt-3 whitespace-pre-wrap rounded-lg bg-bg-elevated/40 p-3 text-xs text-text-secondary">{report.summary}</div>}
          <div className="mt-3 flex gap-2 text-xs">
            <Tag color="red">高 {report.issueStats.high}</Tag>
            <Tag color="orange">中 {report.issueStats.medium}</Tag>
            <Tag color="blue">低 {report.issueStats.low}</Tag>
          </div>
        </div>
        <div className="rounded-xl border border-border bg-bg-card">
          <div className="border-b border-border/60 px-4 py-2.5 text-sm font-semibold text-text">问题清单</div>
          <div className="divide-y divide-border/40">
            {report.issues.map((i) => (
              <div key={i.id} className="flex items-start gap-3 px-4 py-2.5">
                <input type="checkbox" className="mt-1 w-3.5 h-3.5 accent-accent" checked={i.isResolved} onChange={(e) => void resolveIssue(i, e.target.checked)} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <Tag color={PRIORITY_COLOR[i.priority] || "blue"}>{i.priority}</Tag>
                    <Tag color="gray">{ISSUE_TYPE_LABEL[i.issueType] || i.issueType}</Tag>
                    <span className={`text-sm font-medium ${i.isResolved ? "line-through text-text-tertiary" : "text-text"}`}>{i.title}</span>
                  </div>
                  {i.description && <div className="mt-1 text-xs text-text-secondary">{i.description}</div>}
                  {i.suggestion && <div className="mt-1 text-xs text-green">建议：{i.suggestion}</div>}
                </div>
              </div>
            ))}
            {!report.issues.length && <div className="px-4 py-6 text-center text-xs text-text-tertiary">无问题记录</div>}
          </div>
        </div>
        {/* FIX-D10: 详情弹窗与报告视图状态拆分——弹窗在报告视图分支同样挂载，不会被遮蔽 */}
        {detailModal}
        {polling && <div className="fixed bottom-4 right-4 rounded bg-bg-card border border-accent/30 px-3 py-2 text-xs text-accent shadow">评审进行中…</div>}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader title="需求评审" count={docs.length}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => void load()}><RefreshCw className="w-3.5 h-3.5" /></Button>
            <Button onClick={() => setCreateOpen(true)}><Plus className="w-3.5 h-3.5" /> 新建需求文档</Button>
          </div>
        } />
        <DataTable columns={columns} rows={docs} loading={loading} emptyText="暂无需求文档" emptyHint="点击「新建需求文档」粘贴需求内容"
          rowActions={(row) => (
            <>
              <TextAction icon={<FileText className="w-3.5 h-3.5" />} label="详情" onClick={() => void openDetail(row)} />
              {/* FIX-D10: 长文档截断提示——悬停拆分/评审按钮时说明仅覆盖前 N 字 */}
              <TextAction icon={<Sparkles className="w-3.5 h-3.5" />} label="拆分" onClick={() => void doSplit(row)}
                title={row.wordCount > SPLIT_TRUNCATE_CHARS ? `文档较长（${row.wordCount} 字），拆分将只覆盖前 ${SPLIT_TRUNCATE_CHARS} 字` : undefined} />
              <TextAction icon={<Sparkles className="w-3.5 h-3.5" />} label="六维评审" onClick={() => void doReview(row)}
                title={row.wordCount > REVIEW_TRUNCATE_CHARS ? `文档较长（${row.wordCount} 字），评审将只覆盖前 ${REVIEW_TRUNCATE_CHARS} 字` : undefined} />
              <TextAction icon={<Trash2 className="w-3.5 h-3.5" />} label="删除" danger onClick={() => void doDelete(row)} />
            </>
          )} />
      <Modal open={createOpen} title="新建需求文档" onClose={() => setCreateOpen(false)}
        footer={
          <>
            {/* FIX-D10: 创建（提交）按钮旁的长文档截断提示，N 沿用后端阈值、按前端字符数计算 */}
            {(content.length > REVIEW_TRUNCATE_CHARS || content.length > SPLIT_TRUNCATE_CHARS) && (
              <div className="mr-auto text-right text-xs text-warning">
                {content.length > REVIEW_TRUNCATE_CHARS && <div>文档较长（{content.length} 字），评审将只覆盖前 {REVIEW_TRUNCATE_CHARS} 字</div>}
                {content.length > SPLIT_TRUNCATE_CHARS && <div>文档较长，拆分将只覆盖前 {SPLIT_TRUNCATE_CHARS} 字</div>}
              </div>
            )}
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>取消</Button><Button onClick={() => void create()} loading={saving}>创建</Button>
          </>
        }>
        <div className="space-y-3">
          <Field label="文档标题"><TextInput value={title} onChange={(e) => setTitle(e.target.value)} placeholder="如：设备管理模块需求" /></Field>
          <Field label="需求内容（支持 Markdown）" hint="粘贴 PRD/需求描述，用于 AI 拆分与六维评审">
            <textarea value={content} onChange={(e) => setContent(e.target.value)} rows={10} className="input w-full font-mono text-xs" placeholder="粘贴需求文档内容…" />
          </Field>
        </div>
      </Modal>
      {/* FIX-D10: 详情弹窗已提取为 detailModal，在报告视图分支与主列表分支统一挂载 */}
      {detailModal}
      {polling && <div className="fixed bottom-4 right-4 rounded bg-bg-card border border-accent/30 px-3 py-2 text-xs text-accent shadow">评审进行中…</div>}
    </div>
  );
}
