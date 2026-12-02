import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw, Play } from "lucide-react";
import { wharttestService } from "@/api/services";
import type { UiTestcase, UiPageSteps } from "@/types/wharttest";
import { confirmAction } from "@/components/ConfirmDialog";

/** 测试用例管理 — 用例列表 + 引用步骤（case step）+ 运行 */
export default function TestCasesManage({ projectId }: { projectId: string }) {
  const [cases, setCases] = useState<UiTestcase[]>([]);
  const [pageSteps, setPageSteps] = useState<UiPageSteps[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [steps, setSteps] = useState<any[]>([]);
  const [editing, setEditing] = useState<any | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});
  const [formKind, setFormKind] = useState<"case" | "step">("case");
  const [message, setMessage] = useState("");
  const [running, setRunning] = useState(false);

  const flash = (t: string) => { setMessage(t); setTimeout(() => setMessage(""), 3000); };

  const loadCases = async () => {
    const res = await wharttestService.uiTestcases.list({ projectId });
    if (res.ok) setCases(res.data?.items || []);
  };
  const loadPageSteps = async () => {
    const res = await wharttestService.uiPageSteps.list({ projectId });
    if (res.ok) setPageSteps(res.data?.items || []);
  };
  const loadSteps = useCallback(async () => {
    if (!selectedId) { setSteps([]); return; }
    const res = await wharttestService.uiCaseStepDetails.list({ projectId, testCaseId: selectedId });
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
    const payload = { projectId, ...form };
    const res = editing ? await wharttestService.uiTestcases.update(editing.id, payload) : await wharttestService.uiTestcases.create(payload);
    if (!res.ok) { flash(res.error || "保存失败"); return; }
    flash(editing ? "已更新" : "已创建"); setShowForm(false); void loadCases();
  };
  const delCase = async (row: UiTestcase) => {
    if (!await confirmAction({ title: "删除用例？", message: `即将删除“${row.name}”。`, confirmLabel: "确认删除" })) return;
    await wharttestService.uiTestcases.remove(row.id);
    if (selectedId === row.id) setSelectedId("");
    void loadCases();
  };

  // 引用步骤
  const openNewStep = () => {
    if (!selectedId) { flash("请先选择用例"); return; }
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
    const payload = { projectId, testCaseId: selectedId, ...form, errorRetry: Number(form.errorRetry) || 0, caseSort: Number(form.caseSort) || 0 };
    const res = editing ? await wharttestService.uiCaseStepDetails.update(editing.id, payload) : await wharttestService.uiCaseStepDetails.create(payload);
    if (!res.ok) { flash(res.error || "保存失败"); return; }
    flash(editing ? "已更新" : "已创建"); setShowForm(false); void loadSteps();
  };
  const delStep = async (row: any) => {
    if (!await confirmAction({ title: "删除引用步骤？", message: "即将删除该引用步骤。", confirmLabel: "确认删除" })) return;
    const res = await wharttestService.uiCaseStepDetails.remove(row.id);
    if (!res.ok) { flash(res.error || "删除失败"); return; }
    flash("已删除"); void loadSteps();
  };

  const run = async () => {
    if (!selectedId) return;
    setRunning(true);
    const res = await wharttestService.runUiTestcase(selectedId, projectId);
    setRunning(false);
    flash(res.ok ? `已提交执行，executionId=${res.data?.executionId}` : res.error || "运行失败");
  };

  const pageStepName = (id: string) => pageSteps.find((s) => s.id === id)?.name || "—";

  return (
    <div className="h-full flex gap-3">
      {message && <div className="fixed bottom-4 right-4 z-50 px-4 py-2 rounded border border-accent/40 bg-bg-card text-sm shadow-xl">{message}</div>}
      {/* 左：用例列表 */}
      <aside className="w-72 shrink-0 flex flex-col rounded-lg border border-border/60 bg-bg-card">
        <div className="flex items-center justify-between p-2 border-b border-border/50">
          <span className="text-xs font-semibold text-text-secondary">用例 ({cases.length})</span>
          <div className="flex gap-1">
            <button onClick={() => void loadCases()} className="btn-secondary !py-1 !px-2" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></button>
            <button onClick={openNew} className="btn-primary !py-1 !px-2" title="新建用例"><Plus className="w-3.5 h-3.5" /></button>
          </div>
        </div>
        <div className="flex-1 overflow-auto p-2">
          {cases.map((c) => (
            <div key={c.id} className={`group flex items-center rounded px-2 py-1.5 mb-0.5 cursor-pointer hover:bg-bg-elevated/70 ${selectedId === c.id ? "bg-accent/10" : ""}`} onClick={() => setSelectedId(c.id)}>
              <span className="flex-1 truncate text-xs">{c.name}</span>
              <span className="text-[10px] text-text-tertiary mr-1">{c.level}</span>
              <button onClick={(e) => { e.stopPropagation(); openEdit(c); }} className="hidden group-hover:block p-0.5 text-text-tertiary hover:text-accent" title="编辑"><Pencil className="w-3 h-3" /></button>
              <button onClick={(e) => { e.stopPropagation(); void delCase(c); }} className="hidden group-hover:block p-0.5 text-text-tertiary hover:text-danger" title="删除"><Trash2 className="w-3 h-3" /></button>
            </div>
          ))}
          {cases.length === 0 && <div className="py-8 text-center text-xs text-text-tertiary">暂无用例</div>}
        </div>
      </aside>

      {/* 右：引用步骤 */}
      <section className="flex-1 min-w-0 flex flex-col">
        <div className="flex items-center justify-between mb-3 shrink-0">
          <h2 className="text-sm font-semibold">引用步骤 {selectedId && <span className="text-[10px] text-text-tertiary font-normal">({steps.length})</span>}</h2>
          <div className="flex gap-2">
            <button onClick={() => void run()} disabled={!selectedId || running} className="btn-secondary !py-1.5 !px-2.5 disabled:opacity-40"><Play className="w-3.5 h-3.5" /> {running ? "运行中…" : "运行"}</button>
            <button onClick={openNewStep} disabled={!selectedId} className="btn-primary !py-1.5 !px-2.5 disabled:opacity-40"><Plus className="w-3.5 h-3.5" /> 新建引用步骤</button>
          </div>
        </div>
        <div className="flex-1 min-h-0 overflow-auto rounded-lg border border-border/60">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-bg-elevated/60 text-text-tertiary">
              <tr><th className="text-left px-3 py-2 font-medium border-b border-border/50">排序</th><th className="text-left px-3 py-2 font-medium border-b border-border/50">页面步骤</th><th className="text-left px-3 py-2 font-medium border-b border-border/50">errorRetry</th><th className="text-left px-3 py-2 font-medium border-b border-border/50">caseData</th><th className="w-20 px-3 py-2 border-b border-border/50">操作</th></tr>
            </thead>
            <tbody>
              {steps.map((row) => (
                <tr key={row.id} className="hover:bg-bg-elevated/40">
                  <td className="px-3 py-2 border-b border-border/30">{row.caseSort}</td>
                  <td className="px-3 py-2 border-b border-border/30">{pageStepName(row.pageStepId)}</td>
                  <td className="px-3 py-2 border-b border-border/30">{row.errorRetry}</td>
                  <td className="px-3 py-2 border-b border-border/30 font-mono text-text-secondary max-w-xs truncate">{row.caseData}</td>
                  <td className="px-3 py-2 border-b border-border/30 whitespace-nowrap">
                    <button onClick={() => openEditStep(row)} className="p-1 text-text-tertiary hover:text-accent" title="编辑"><Pencil className="w-3.5 h-3.5" /></button>
                    <button onClick={() => void delStep(row)} className="p-1 text-text-tertiary hover:text-danger" title="删除"><Trash2 className="w-3.5 h-3.5" /></button>
                  </td>
                </tr>
              ))}
              {steps.length === 0 && <tr><td colSpan={5} className="px-3 py-10 text-center text-text-tertiary">{selectedId ? "该用例暂无引用步骤" : "请选择左侧用例"}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-lg rounded-lg border border-border bg-bg-card shadow-2xl">
            <div className="px-4 py-3 border-b border-border/60 font-semibold text-sm">{editing ? "编辑" : "新建"}{formKind === "case" ? "用例" : "引用步骤"}</div>
            <div className="p-4 space-y-3">
              {formKind === "case" && (
                <>
                  <label className="block"><span className="block text-xs text-text-secondary mb-1">名称</span><input value={form.name || ""} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent" /></label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block"><span className="block text-xs text-text-secondary mb-1">级别</span>
                      <select value={form.level || "P2"} onChange={(e) => setForm({ ...form, level: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent">
                        {["P0", "P1", "P2", "P3"].map((l) => <option key={l} value={l}>{l}</option>)}
                      </select></label>
                    <label className="block"><span className="block text-xs text-text-secondary mb-1">状态</span><input value={form.status || ""} onChange={(e) => setForm({ ...form, status: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent" /></label>
                  </div>
                  <label className="block"><span className="block text-xs text-text-secondary mb-1">描述</span><textarea value={form.description || ""} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={3} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent" /></label>
                </>
              )}
              {formKind === "step" && (
                <>
                  <label className="block"><span className="block text-xs text-text-secondary mb-1">引用页面步骤</span>
                    <select value={form.pageStepId || ""} onChange={(e) => setForm({ ...form, pageStepId: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent">
                      <option value="">（选择）</option>
                      {pageSteps.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select></label>
                  <label className="block"><span className="block text-xs text-text-secondary mb-1">caseData（JSON）</span><textarea value={form.caseData || ""} onChange={(e) => setForm({ ...form, caseData: e.target.value })} rows={4} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs font-mono outline-none focus:border-accent" /></label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block"><span className="block text-xs text-text-secondary mb-1">errorRetry</span><input type="number" value={form.errorRetry ?? 0} onChange={(e) => setForm({ ...form, errorRetry: Number(e.target.value) })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent" /></label>
                    <label className="block"><span className="block text-xs text-text-secondary mb-1">case_sort</span><input type="number" value={form.caseSort ?? 0} onChange={(e) => setForm({ ...form, caseSort: Number(e.target.value) })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent" /></label>
                  </div>
                </>
              )}
            </div>
            <div className="px-4 py-3 border-t border-border/60 flex justify-end gap-2">
              <button onClick={() => setShowForm(false)} className="btn-secondary !py-1.5">取消</button>
              <button onClick={() => void (formKind === "case" ? saveCase() : saveStep())} className="btn-primary !py-1.5">保存</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
