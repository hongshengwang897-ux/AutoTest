import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw, Play } from "lucide-react";
import { autotestService } from "@/api/services";
import type { UiTestcase, UiPageSteps } from "@/types/autotest";
import Modal from "@/components/ui/Modal";
import DataTable, { TextAction, Tag } from "@/components/ui/DataTable";
import Popconfirm from "@/components/ui/Popconfirm";
import { toast } from "@/components/ui/Toast";
import { Field, TextInput, TextArea, Select, Button, PageHeader } from "@/components/ui/Form";

/** 测试用例管理 — 用例列表 + 引用步骤（case step）+ 运行（AutoTest 模式） */
export default function TestCasesManage({ projectId }: { projectId: string }) {
  const [cases, setCases] = useState<UiTestcase[]>([]);
  const [pageSteps, setPageSteps] = useState<UiPageSteps[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [steps, setSteps] = useState<any[]>([]);
  const [editing, setEditing] = useState<any | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});
  const [formKind, setFormKind] = useState<"case" | "step">("case");
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);

  const loadCases = async () => {
    const res = await autotestService.uiTestcases.list({ projectId });
    if (res.ok) setCases(res.data?.items || []);
  };
  const loadPageSteps = async () => {
    const res = await autotestService.uiPageSteps.list({ projectId });
    if (res.ok) setPageSteps(res.data?.items || []);
  };
  const loadSteps = useCallback(async () => {
    if (!selectedId) { setSteps([]); return; }
    const res = await autotestService.uiCaseStepDetails.list({ projectId, testCaseId: selectedId });
    if (res.ok) setSteps(res.data?.items || []);
  }, [projectId, selectedId]);

  useEffect(() => { void loadCases(); void loadPageSteps(); }, [projectId]);
  useEffect(() => { void loadSteps(); }, [loadSteps]);

  const openNew = () => {
    setEditing(null);
    setFormKind("case");
    setForm({ name: "", description: "", level: "P2", status: "draft", moduleId: "" });
    setShowForm(true);
  };
  const openEdit = (row: UiTestcase) => {
    setEditing(row);
    setFormKind("case");
    setForm({ name: row.name, description: row.description || "", level: row.level || "P2", status: row.status || "draft", moduleId: row.moduleId || "" });
    setShowForm(true);
  };
  const saveCase = async () => {
    if (!String(form.name || "").trim()) { toast.warning("请输入用例名称"); return; }
    setSaving(true);
    try {
      const payload = { projectId, ...form };
      const res = editing ? await autotestService.uiTestcases.update(editing.id, payload, projectId) : await autotestService.uiTestcases.create(payload);
      if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      toast.success(editing ? "已更新" : "已创建"); setShowForm(false); void loadCases();
    } finally {
      setSaving(false);
    }
  };
  const delCase = async (row: UiTestcase) => {
    const res = await autotestService.uiTestcases.remove(row.id, projectId);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("已删除");
    if (selectedId === row.id) setSelectedId("");
    void loadCases();
  };

  // 引用步骤
  const openNewStep = () => {
    if (!selectedId) { toast.warning("请先选择用例"); return; }
    setEditing(null);
    setFormKind("step");
    setForm({ pageStepId: "", caseData: "{}", errorRetry: 0, caseSort: steps.length });
    setShowForm(true);
  };
  const openEditStep = (row: any) => {
    setEditing(row);
    setFormKind("step");
    setForm({ pageStepId: row.pageStepId || "", caseData: row.caseData || "{}", errorRetry: Number(row.errorRetry) || 0, caseSort: Number(row.caseSort) || 0 });
    setShowForm(true);
  };
  const saveStep = async () => {
    if (!form.pageStepId) { toast.warning("请选择引用的页面步骤"); return; }
    setSaving(true);
    try {
      const payload = { projectId, testCaseId: selectedId, ...form, errorRetry: Number(form.errorRetry) || 0, caseSort: Number(form.caseSort) || 0 };
      const res = editing ? await autotestService.uiCaseStepDetails.update(editing.id, payload, projectId) : await autotestService.uiCaseStepDetails.create(payload);
      if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      toast.success(editing ? "已更新" : "已创建"); setShowForm(false); void loadSteps();
    } finally {
      setSaving(false);
    }
  };
  const delStep = async (row: any) => {
    const res = await autotestService.uiCaseStepDetails.remove(row.id, projectId);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("已删除"); void loadSteps();
  };

  const run = async () => {
    if (!selectedId) return;
    setRunning(true);
    try {
      const selectedCase = cases.find((c) => c.id === selectedId);
      const res = await autotestService.runUiTestcase(selectedId, projectId, selectedCase?.envConfigId || undefined);
      if (res.ok) toast.success(`已提交执行，executionId=${res.data?.executionId}`);
      else toast.error(res.error || "运行失败");
    } finally {
      setRunning(false);
    }
  };

  const pageStepName = (id: string) => pageSteps.find((s) => s.id === id)?.name || "—";

  return (
    <div className="h-full flex gap-3">
      {/* 左：用例列表 */}
      <aside className="w-72 shrink-0 flex flex-col rounded-lg border border-border/60 bg-bg-card">
        <div className="flex items-center justify-between p-2 border-b border-border/50">
          <span className="text-xs font-semibold text-text-secondary">用例 ({cases.length})</span>
          <div className="flex gap-1">
            <Button variant="secondary" onClick={() => void loadCases()} className="!py-1 !px-2" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></Button>
            <Button onClick={openNew} className="!py-1 !px-2" title="新建用例"><Plus className="w-3.5 h-3.5" /></Button>
          </div>
        </div>
        <div className="flex-1 overflow-auto p-2">
          {cases.map((c) => (
            <div key={c.id} className={`group flex items-center rounded px-2 py-1.5 mb-0.5 cursor-pointer hover:bg-bg-elevated/70 ${selectedId === c.id ? "bg-accent/10" : ""}`} onClick={() => setSelectedId(c.id)}>
              <span className="flex-1 truncate text-xs">{c.name}</span>
              <span className="text-[10px] text-text-tertiary mr-1">{c.level}</span>
              <button onClick={(e) => { e.stopPropagation(); openEdit(c); }} className="hidden group-hover:block p-0.5 text-text-tertiary hover:text-accent" title="编辑"><Pencil className="w-3 h-3" /></button>
              <Popconfirm title={`确定删除该用例「${c.name}」？`} onConfirm={() => void delCase(c)}>
                <button onClick={(e) => e.stopPropagation()} className="hidden group-hover:block p-0.5 text-text-tertiary hover:text-danger" title="删除"><Trash2 className="w-3 h-3" /></button>
              </Popconfirm>
            </div>
          ))}
          {cases.length === 0 && <div className="py-8 text-center text-xs text-text-tertiary">暂无用例</div>}
        </div>
      </aside>

      {/* 右：引用步骤 */}
      <section className="flex-1 min-w-0 flex flex-col">
        <PageHeader
          title="引用步骤"
          count={selectedId ? steps.length : undefined}
          actions={
            <>
              <Button variant="secondary" onClick={() => void run()} disabled={!selectedId} loading={running} className="!py-1.5 !px-2.5"><Play className="w-3.5 h-3.5" /> {running ? "运行中…" : "运行"}</Button>
              <Button onClick={openNewStep} disabled={!selectedId} className="!py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 新建引用步骤</Button>
            </>
          }
        />
        <DataTable
          columns={[
            { key: "caseSort", title: "排序", render: (r) => Number(r.caseSort) || 0 },
            { key: "pageStepId", title: "页面步骤", render: (r) => <Tag color="blue">{pageStepName(r.pageStepId)}</Tag> },
            { key: "errorRetry", title: "errorRetry", render: (r) => <Tag color="orange">{Number(r.errorRetry) || 0}</Tag> },
            { key: "caseData", title: "caseData", render: (r) => r.caseData
              ? <span title={r.caseData} className="block max-w-xs truncate font-mono text-accent">{r.caseData}</span>
              : <span className="text-text-tertiary">-</span> },
          ]}
          rows={steps}
          loading={false}
          emptyText={selectedId ? "该用例暂无引用步骤" : "请选择左侧用例"}
          emptyHint={selectedId ? "点击右上角「新建引用步骤」开始" : undefined}
          pagination
          rowActions={(r) => (
            <>
              <TextAction icon={<Pencil className="w-3 h-3" />} label="编辑" onClick={() => openEditStep(r)} />
              <Popconfirm title="确定删除该引用步骤？" onConfirm={() => void delStep(r)}>
                <TextAction icon={<Trash2 className="w-3 h-3" />} label="删除" danger onClick={() => {}} />
              </Popconfirm>
            </>
          )}
        />
      </section>

      <Modal
        open={showForm}
        title={(editing ? "编辑" : "新建") + (formKind === "case" ? "用例" : "引用步骤")}
        onClose={() => setShowForm(false)}
        width={formKind === "case" ? "max-w-lg" : "max-w-lg"}
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowForm(false)}>取消</Button>
            <Button loading={saving} onClick={() => void (formKind === "case" ? saveCase() : saveStep())}>保存</Button>
          </>
        }
      >
        {formKind === "case" ? (
          <div className="space-y-3">
            <Field label="名称" required><TextInput value={form.name || ""} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="级别">
                <Select value={form.level || "P2"} onChange={(e) => setForm({ ...form, level: e.target.value })}>
                  {["P0", "P1", "P2", "P3"].map((l) => <option key={l} value={l}>{l}</option>)}
                </Select>
              </Field>
              <Field label="状态"><TextInput value={form.status || ""} onChange={(e) => setForm({ ...form, status: e.target.value })} /></Field>
            </div>
            <Field label="描述"><TextArea rows={3} value={form.description || ""} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
          </div>
        ) : (
          <div className="space-y-3">
            <Field label="引用页面步骤" required>
              <Select value={form.pageStepId || ""} onChange={(e) => setForm({ ...form, pageStepId: e.target.value })}>
                <option value="">（选择）</option>
                {pageSteps.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </Field>
            <Field label="caseData（JSON）"><TextArea rows={4} value={form.caseData || ""} onChange={(e) => setForm({ ...form, caseData: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="errorRetry"><TextInput type="number" value={form.errorRetry ?? 0} onChange={(e) => setForm({ ...form, errorRetry: Number(e.target.value) })} /></Field>
              <Field label="case_sort"><TextInput type="number" value={form.caseSort ?? 0} onChange={(e) => setForm({ ...form, caseSort: Number(e.target.value) })} /></Field>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}