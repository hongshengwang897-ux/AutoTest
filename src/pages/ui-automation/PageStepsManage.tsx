import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw } from "lucide-react";
import { autotestService } from "@/api/services";
import type { UiPage, UiPageSteps, UiStepType } from "@/types/autotest";
import Modal from "@/components/ui/Modal";
import DataTable, { TextAction, Tag } from "@/components/ui/DataTable";
import Popconfirm from "@/components/ui/Popconfirm";
import { toast } from "@/components/ui/Toast";
import { Field, TextInput, TextArea, Select, Button, PageHeader } from "@/components/ui/Form";

const STEP_TYPES: { value: UiStepType; label: string }[] = [
  { value: 0, label: "元素操作" },
  { value: 1, label: "断言" },
  { value: 2, label: "SQL" },
  { value: 3, label: "自定义变量" },
  { value: 4, label: "条件判断" },
  { value: 5, label: "Python" },
];

const emptyDetail = (pageStepId: string) => ({
  pageStepId, stepType: 0 as UiStepType, elementId: "", stepSort: 0,
  opeKey: "", opeValue: "{}", sqlExecute: "", custom: "", conditionValue: "", func: "", description: "",
});

// FIX-C1: 字段值渲染/回显守卫——null/undefined → 兜底值，对象（后端 JSON 字段自动展开，如 opeValue）→ JSON.stringify，
// 其余 → String()；避免对象直接进 React child / textarea value 触发崩溃
const toFormText = (v: unknown, fallback = ""): string => {
  if (v === null || v === undefined) return fallback;
  if (typeof v === "object") {
    try { return JSON.stringify(v, null, 2); } catch { return fallback; }
  }
  if (typeof v === "string" && v === "") return fallback;
  return String(v);
};
const renderScalar = (v: unknown): string => {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") {
    try { return JSON.stringify(v); } catch { return String(v); }
  }
  return String(v);
};

/** 页面步骤管理 — 左侧步骤列表 + 右侧步骤明细编辑（AutoTest 模式） */
export default function PageStepsManage({ projectId }: { projectId: string }) {
  const [steps, setSteps] = useState<UiPageSteps[]>([]);
  const [pages, setPages] = useState<UiPage[]>([]);
  const [pageFilter, setPageFilter] = useState("");
  const [selectedStepId, setSelectedStepId] = useState("");
  const [details, setDetails] = useState<any[]>([]);
  const [editing, setEditing] = useState<any | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<Record<string, any>>(emptyDetail(""));

  const loadPages = async () => {
    const res = await autotestService.uiPages.list({ projectId });
    if (res.ok) setPages(res.data?.items || []);
    else toast.error(res.error || "加载页面失败");
  };
  const loadSteps = async () => {
    const res = await autotestService.uiPageSteps.list({ projectId, pageId: pageFilter || undefined });
    if (res.ok) setSteps(res.data?.items || []);
    else toast.error(res.error || "加载页面步骤失败");
  };
  const loadDetails = useCallback(async () => {
    if (!selectedStepId) { setDetails([]); return; }
    const res = await autotestService.uiPageStepDetails.list({ projectId, pageStepId: selectedStepId });
    if (res.ok) setDetails(res.data?.items || []);
  }, [projectId, selectedStepId]);

  useEffect(() => { void loadPages(); }, [projectId]);
  useEffect(() => { void loadSteps(); }, [projectId, pageFilter]);
  useEffect(() => { void loadDetails(); }, [loadDetails]);

  const openNewDetail = () => {
    if (!selectedStepId) { toast.warning("请先选择一个页面步骤"); return; }
    setEditing(null);
    setForm(emptyDetail(selectedStepId));
    setShowForm(true);
  };
  const openEditDetail = (row: any) => {
    setEditing(row);
    // FIX-C1: opeValue 等字段可能被后端 JSON 展开成对象，回显前统一转字符串
    setForm({
      pageStepId: row.pageStepId, stepType: Number(row.stepType) || 0, elementId: renderScalar(row.elementId) || "",
      stepSort: Number(row.stepSort) || 0, opeKey: renderScalar(row.opeKey), opeValue: toFormText(row.opeValue, "{}"),
      sqlExecute: toFormText(row.sqlExecute), custom: toFormText(row.custom), conditionValue: toFormText(row.conditionValue),
      func: toFormText(row.func), description: toFormText(row.description),
    });
    setShowForm(true);
  };
  const saveDetail = async () => {
    setSaving(true);
    try {
      const payload = { ...form, projectId, stepType: Number(form.stepType) };
      const res = editing ? await autotestService.uiPageStepDetails.update(editing.id, payload, projectId) : await autotestService.uiPageStepDetails.create(payload);
      if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      toast.success(editing ? "已更新" : "已创建"); setShowForm(false); void loadDetails();
    } finally {
      setSaving(false);
    }
  };
  const delDetail = async (row: any) => {
    const res = await autotestService.uiPageStepDetails.remove(row.id, projectId);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("已删除"); void loadDetails();
  };
  const delStep = async (row: UiPageSteps) => {
    const res = await autotestService.uiPageSteps.remove(row.id, projectId);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("已删除");
    if (selectedStepId === row.id) setSelectedStepId("");
    void loadSteps();
  };

  const stepType = Number(form.stepType) as UiStepType;
  const pageName = (id: string) => pages.find((p) => p.id === id)?.name || "—";

  return (
    <div className="h-full flex gap-3">
      {/* 左：页面步骤列表（页面筛选 + 刷新保持） */}
      <aside className="w-72 shrink-0 flex flex-col rounded-lg border border-border/60 bg-bg-card">
        <div className="flex items-center justify-between p-2 border-b border-border/50">
          <Select value={pageFilter} onChange={(e) => setPageFilter(e.target.value)} className="!py-1 !px-2 flex-1 mr-2">
            <option value="">全部页面</option>
            {pages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          <Button variant="secondary" onClick={() => void loadSteps()} className="!py-1 !px-2" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></Button>
        </div>
        <div className="flex-1 overflow-auto p-2">
          {steps.map((s) => (
            <div key={s.id} className={`group flex items-center rounded px-2 py-1.5 mb-0.5 cursor-pointer hover:bg-bg-elevated/70 ${selectedStepId === s.id ? "bg-accent/10" : ""}`} onClick={() => setSelectedStepId(s.id)}>
              <span className="flex-1 truncate text-xs">{s.name}</span>
              <span className="text-[10px] text-text-tertiary mr-1">{pageName(s.pageId)}</span>
              <Popconfirm title={`确定删除该页面步骤「${s.name}」？`} onConfirm={() => void delStep(s)}>
                <button className="hidden group-hover:block p-0.5 text-text-tertiary hover:text-danger" title="删除步骤"><Trash2 className="w-3 h-3" /></button>
              </Popconfirm>
            </div>
          ))}
          {steps.length === 0 && <div className="py-8 text-center text-xs text-text-tertiary">暂无页面步骤</div>}
        </div>
      </aside>

      {/* 右：明细编辑 */}
      <section className="flex-1 min-w-0 flex flex-col">
        <PageHeader
          title="步骤明细"
          count={selectedStepId ? details.length : undefined}
          actions={
            <Button onClick={openNewDetail} disabled={!selectedStepId} className="!py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 新建明细</Button>
          }
        />
        <DataTable
          columns={[
            { key: "stepSort", title: "排序", render: (r) => Number(r.stepSort) || 0 },
            { key: "stepType", title: "类型", render: (r) => <Tag color="blue">{STEP_TYPES[Number(r.stepType)]?.label ?? r.stepType}</Tag> },
            { key: "elementId", title: "元素 ID", render: (r) => r.elementId
              ? <span title={r.elementId} className="block max-w-[8rem] truncate font-mono text-accent">{r.elementId}</span>
              : <span className="text-text-tertiary">-</span> },
            // FIX-C1: 描述等文本列渲染前守卫（对象 → JSON 字符串），避免 React child 崩溃
            { key: "description", title: "描述", render: (r) => <span className="block max-w-xs truncate">{renderScalar(r.description) || "-"}</span> },
          ]}
          rows={details}
          loading={false}
          emptyText={selectedStepId ? "该步骤暂无明细" : "请选择左侧页面步骤"}
          emptyHint={selectedStepId ? "点击右上角「新建明细」开始" : undefined}
          pagination
          rowActions={(r) => (
            <>
              <TextAction icon={<Pencil className="w-3 h-3" />} label="编辑" onClick={() => openEditDetail(r)} />
              <Popconfirm title="确定删除该步骤明细？" onConfirm={() => void delDetail(r)}>
                <TextAction icon={<Trash2 className="w-3 h-3" />} label="删除" danger onClick={() => {}} />
              </Popconfirm>
            </>
          )}
        />
      </section>

      <Modal
        open={showForm}
        title={(editing ? "编辑" : "新建") + "步骤明细"}
        onClose={() => setShowForm(false)}
        width="max-w-xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowForm(false)}>取消</Button>
            <Button loading={saving} onClick={() => void saveDetail()}>保存</Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <span className="mb-1.5 block text-xs font-medium text-text-secondary">步骤类型</span>
            <div className="flex flex-wrap gap-2">
              {STEP_TYPES.map((t) => {
                const disabled = t.value === 2; // SQL 步骤当前版本暂不执行，置灰
                return (
                  <button key={t.value} type="button" disabled={disabled}
                    onClick={() => { if (!disabled) setForm({ ...form, stepType: t.value }); }}
                    title={disabled ? "SQL 步骤当前版本暂不执行" : undefined}
                    className={`rounded-lg border px-2.5 py-1 text-xs transition-colors ${stepType === t.value ? "border-accent bg-accent/10 text-accent" : "border-border/60 text-text-secondary hover:text-text"} ${disabled ? "opacity-40 cursor-not-allowed hover:text-text-secondary" : "cursor-pointer"}`}>
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          {(stepType === 0 || stepType === 1) && (
            <>
              <Field label="元素 ID" required><TextInput className="font-mono" value={form.elementId || ""} onChange={(e) => setForm({ ...form, elementId: e.target.value })} /></Field>
              <Field label="操作键 opeKey"><TextInput value={form.opeKey || ""} onChange={(e) => setForm({ ...form, opeKey: e.target.value })} /></Field>
              <Field label={`操作值 opeValue（JSON${stepType === 1 ? "，断言含 expected 字段" : ""}）`}>
                <TextArea rows={4} value={form.opeValue || ""} onChange={(e) => setForm({ ...form, opeValue: e.target.value })} placeholder={stepType === 1 ? '{"expected":"..."}' : "{}"} />
              </Field>
            </>
          )}
          {stepType === 2 && (
            <Field label="SQL 执行">
              <TextArea rows={5} value={form.sqlExecute || ""} onChange={(e) => setForm({ ...form, sqlExecute: e.target.value })} />
              <p className="mt-1 text-xs text-amber-600">⚠️ 当前版本暂不执行：SQL 步骤会被跳过（status=skipped），配置内容会保存但不生效。</p>
            </Field>
          )}
          {stepType === 3 && (
            <Field label="自定义变量" required><TextArea rows={4} value={form.custom || ""} onChange={(e) => setForm({ ...form, custom: e.target.value })} /></Field>
          )}
          {stepType === 4 && (
            <Field label="条件表达式" required><TextArea rows={4} value={form.conditionValue || ""} onChange={(e) => setForm({ ...form, conditionValue: e.target.value })} /></Field>
          )}
          {stepType === 5 && (
            <Field label="Python 脚本" required><TextArea rows={6} value={form.func || ""} onChange={(e) => setForm({ ...form, func: e.target.value })} /></Field>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Field label="排序 stepSort"><TextInput type="number" value={form.stepSort ?? 0} onChange={(e) => setForm({ ...form, stepSort: Number(e.target.value) })} /></Field>
            <Field label="描述"><TextInput value={form.description || ""} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
          </div>
        </div>
      </Modal>
    </div>
  );
}