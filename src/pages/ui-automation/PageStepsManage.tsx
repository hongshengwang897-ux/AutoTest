import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw } from "lucide-react";
import { wharttestService } from "@/api/services";
import type { UiPage, UiPageSteps, UiStepType } from "@/types/wharttest";
import { confirmAction } from "@/components/ConfirmDialog";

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

/** 页面步骤管理 — 左侧步骤列表 + 右侧步骤明细编辑 */
export default function PageStepsManage({ projectId }: { projectId: string }) {
  const [steps, setSteps] = useState<UiPageSteps[]>([]);
  const [pages, setPages] = useState<UiPage[]>([]);
  const [pageFilter, setPageFilter] = useState("");
  const [selectedStepId, setSelectedStepId] = useState("");
  const [details, setDetails] = useState<any[]>([]);
  const [editing, setEditing] = useState<any | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, any>>(emptyDetail(""));
  const [message, setMessage] = useState("");

  const flash = (t: string) => { setMessage(t); setTimeout(() => setMessage(""), 2500); };

  const loadPages = async () => {
    const res = await wharttestService.uiPages.list({ projectId });
    if (res.ok) setPages(res.data?.items || []);
  };
  const loadSteps = async () => {
    const res = await wharttestService.uiPageSteps.list({ projectId, pageId: pageFilter || undefined });
    if (res.ok) setSteps(res.data?.items || []);
  };
  const loadDetails = useCallback(async () => {
    if (!selectedStepId) { setDetails([]); return; }
    const res = await wharttestService.uiPageStepDetails.list({ projectId, pageStepId: selectedStepId });
    if (res.ok) setDetails(res.data?.items || []);
  }, [projectId, selectedStepId]);

  useEffect(() => { void loadPages(); }, [projectId]);
  useEffect(() => { void loadSteps(); }, [projectId, pageFilter]);
  useEffect(() => { void loadDetails(); }, [loadDetails]);

  const openNewDetail = () => {
    if (!selectedStepId) { flash("请先选择一个页面步骤"); return; }
    setEditing(null);
    setForm(emptyDetail(selectedStepId));
    setShowForm(true);
  };
  const openEditDetail = (row: any) => {
    setEditing(row);
    setForm({
      pageStepId: row.pageStepId, stepType: Number(row.stepType) || 0, elementId: row.elementId || "",
      stepSort: Number(row.stepSort) || 0, opeKey: row.opeKey || "", opeValue: row.opeValue || "{}",
      sqlExecute: row.sqlExecute || "", custom: row.custom || "", conditionValue: row.conditionValue || "",
      func: row.func || "", description: row.description || "",
    });
    setShowForm(true);
  };
  const saveDetail = async () => {
    const payload = { ...form, projectId, stepType: Number(form.stepType) };
    const res = editing ? await wharttestService.uiPageStepDetails.update(editing.id, payload) : await wharttestService.uiPageStepDetails.create(payload);
    if (!res.ok) { flash(res.error || "保存失败"); return; }
    flash(editing ? "已更新" : "已创建"); setShowForm(false); void loadDetails();
  };
  const delDetail = async (row: any) => {
    if (!await confirmAction({ title: "删除步骤明细？", message: "即将删除该明细。", confirmLabel: "确认删除" })) return;
    const res = await wharttestService.uiPageStepDetails.remove(row.id);
    if (!res.ok) { flash(res.error || "删除失败"); return; }
    flash("已删除"); void loadDetails();
  };
  const delStep = async (row: UiPageSteps) => {
    if (!await confirmAction({ title: "删除页面步骤？", message: `即将删除“${row.name}”。`, confirmLabel: "确认删除" })) return;
    await wharttestService.uiPageSteps.remove(row.id);
    if (selectedStepId === row.id) setSelectedStepId("");
    void loadSteps();
  };

  const stepType = Number(form.stepType) as UiStepType;
  const pageName = (id: string) => pages.find((p) => p.id === id)?.name || "—";

  return (
    <div className="h-full flex gap-3">
      {message && <div className="fixed bottom-4 right-4 z-50 px-4 py-2 rounded border border-accent/40 bg-bg-card text-sm shadow-xl">{message}</div>}
      {/* 左：页面步骤列表 */}
      <aside className="w-72 shrink-0 flex flex-col rounded-lg border border-border/60 bg-bg-card">
        <div className="flex items-center justify-between p-2 border-b border-border/50">
          <select value={pageFilter} onChange={(e) => setPageFilter(e.target.value)} className="flex-1 bg-bg-elevated border border-border/60 rounded px-2 py-1 text-xs outline-none focus:border-accent mr-2">
            <option value="">全部页面</option>
            {pages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button onClick={() => void loadSteps()} className="btn-secondary !py-1 !px-2" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></button>
        </div>
        <div className="flex-1 overflow-auto p-2">
          {steps.map((s) => (
            <div key={s.id} className={`group flex items-center rounded px-2 py-1.5 mb-0.5 cursor-pointer hover:bg-bg-elevated/70 ${selectedStepId === s.id ? "bg-accent/10" : ""}`} onClick={() => setSelectedStepId(s.id)}>
              <span className="flex-1 truncate text-xs">{s.name}</span>
              <span className="text-[10px] text-text-tertiary mr-1">{pageName(s.pageId)}</span>
              <button onClick={(e) => { e.stopPropagation(); void delStep(s); }} className="hidden group-hover:block p-0.5 text-text-tertiary hover:text-danger" title="删除步骤"><Trash2 className="w-3 h-3" /></button>
            </div>
          ))}
          {steps.length === 0 && <div className="py-8 text-center text-xs text-text-tertiary">暂无页面步骤</div>}
        </div>
      </aside>

      {/* 右：明细编辑 */}
      <section className="flex-1 min-w-0 flex flex-col">
        <div className="flex items-center justify-between mb-3 shrink-0">
          <h2 className="text-sm font-semibold">步骤明细 {selectedStepId && <span className="text-[10px] text-text-tertiary font-normal">({details.length})</span>}</h2>
          <button onClick={openNewDetail} disabled={!selectedStepId} className="btn-primary !py-1.5 !px-2.5 disabled:opacity-40"><Plus className="w-3.5 h-3.5" /> 新建明细</button>
        </div>
        <div className="flex-1 min-h-0 overflow-auto rounded-lg border border-border/60">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-bg-elevated/60 text-text-tertiary">
              <tr><th className="text-left px-3 py-2 font-medium border-b border-border/50">排序</th><th className="text-left px-3 py-2 font-medium border-b border-border/50">类型</th><th className="text-left px-3 py-2 font-medium border-b border-border/50">元素</th><th className="text-left px-3 py-2 font-medium border-b border-border/50">描述</th><th className="w-20 px-3 py-2 border-b border-border/50">操作</th></tr>
            </thead>
            <tbody>
              {details.map((row) => (
                <tr key={row.id} className="hover:bg-bg-elevated/40">
                  <td className="px-3 py-2 border-b border-border/30">{row.stepSort}</td>
                  <td className="px-3 py-2 border-b border-border/30">{STEP_TYPES[Number(row.stepType)]?.label ?? row.stepType}</td>
                  <td className="px-3 py-2 border-b border-border/30 font-mono text-text-secondary max-w-[8rem] truncate">{row.elementId || "—"}</td>
                  <td className="px-3 py-2 border-b border-border/30 max-w-xs truncate">{row.description}</td>
                  <td className="px-3 py-2 border-b border-border/30 whitespace-nowrap">
                    <button onClick={() => openEditDetail(row)} className="p-1 text-text-tertiary hover:text-accent" title="编辑"><Pencil className="w-3.5 h-3.5" /></button>
                    <button onClick={() => void delDetail(row)} className="p-1 text-text-tertiary hover:text-danger" title="删除"><Trash2 className="w-3.5 h-3.5" /></button>
                  </td>
                </tr>
              ))}
              {details.length === 0 && <tr><td colSpan={5} className="px-3 py-10 text-center text-text-tertiary">{selectedStepId ? "该步骤暂无明细" : "请选择左侧页面步骤"}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-xl max-h-[90vh] rounded-lg border border-border bg-bg-card shadow-2xl flex flex-col">
            <div className="px-4 py-3 border-b border-border/60 font-semibold text-sm">{editing ? "编辑" : "新建"}步骤明细</div>
            <div className="p-4 space-y-3 overflow-auto">
              <div>
                <span className="block text-xs text-text-secondary mb-1">步骤类型</span>
                <div className="flex flex-wrap gap-2">
                  {STEP_TYPES.map((t) => (
                    <label key={t.value} className={`flex items-center gap-1.5 px-2 py-1 rounded border text-xs cursor-pointer ${stepType === t.value ? "border-accent text-accent bg-accent/10" : "border-border/60 text-text-secondary"}`}>
                      <input type="radio" name="stepType" checked={stepType === t.value} onChange={() => setForm({ ...form, stepType: t.value })} className="accent-accent" />
                      {t.label}
                    </label>
                  ))}
                </div>
              </div>

              {(stepType === 0 || stepType === 1) && (
                <>
                  <label className="block"><span className="block text-xs text-text-secondary mb-1">元素 ID</span><input value={form.elementId || ""} onChange={(e) => setForm({ ...form, elementId: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs font-mono outline-none focus:border-accent" /></label>
                  <label className="block"><span className="block text-xs text-text-secondary mb-1">操作键 opeKey</span><input value={form.opeKey || ""} onChange={(e) => setForm({ ...form, opeKey: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent" /></label>
                  <label className="block"><span className="block text-xs text-text-secondary mb-1">操作值 opeValue（JSON{stepType === 1 ? "，断言含 expected 字段" : ""}）</span>
                    <textarea value={form.opeValue || ""} onChange={(e) => setForm({ ...form, opeValue: e.target.value })} rows={4} placeholder={stepType === 1 ? '{"expected":"..."}' : "{}"} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs font-mono outline-none focus:border-accent" /></label>
                </>
              )}
              {stepType === 2 && (
                <label className="block"><span className="block text-xs text-text-secondary mb-1">SQL 执行</span><textarea value={form.sqlExecute || ""} onChange={(e) => setForm({ ...form, sqlExecute: e.target.value })} rows={5} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs font-mono outline-none focus:border-accent" /></label>
              )}
              {stepType === 3 && (
                <label className="block"><span className="block text-xs text-text-secondary mb-1">自定义变量</span><textarea value={form.custom || ""} onChange={(e) => setForm({ ...form, custom: e.target.value })} rows={4} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs font-mono outline-none focus:border-accent" /></label>
              )}
              {stepType === 4 && (
                <label className="block"><span className="block text-xs text-text-secondary mb-1">条件表达式</span><textarea value={form.conditionValue || ""} onChange={(e) => setForm({ ...form, conditionValue: e.target.value })} rows={4} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs font-mono outline-none focus:border-accent" /></label>
              )}
              {stepType === 5 && (
                <label className="block"><span className="block text-xs text-text-secondary mb-1">Python 脚本</span><textarea value={form.func || ""} onChange={(e) => setForm({ ...form, func: e.target.value })} rows={6} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs font-mono outline-none focus:border-accent" /></label>
              )}

              <div className="grid grid-cols-2 gap-3">
                <label className="block"><span className="block text-xs text-text-secondary mb-1">排序 stepSort</span><input type="number" value={form.stepSort ?? 0} onChange={(e) => setForm({ ...form, stepSort: Number(e.target.value) })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent" /></label>
                <label className="block"><span className="block text-xs text-text-secondary mb-1">描述</span><input value={form.description || ""} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent" /></label>
              </div>
            </div>
            <div className="px-4 py-3 border-t border-border/60 flex justify-end gap-2 shrink-0">
              <button onClick={() => setShowForm(false)} className="btn-secondary !py-1.5">取消</button>
              <button onClick={() => void saveDetail()} className="btn-primary !py-1.5">保存</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
