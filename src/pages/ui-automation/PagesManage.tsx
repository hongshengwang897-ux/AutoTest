import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw } from "lucide-react";
import { wharttestService } from "@/api/services";
import type { UiPage, UiModule } from "@/types/wharttest";
import { confirmAction } from "@/components/ConfirmDialog";

/** 页面管理 — 被测页面的 URL 与归属模块 */
export default function PagesManage({ projectId }: { projectId: string }) {
  const [items, setItems] = useState<UiPage[]>([]);
  const [modules, setModules] = useState<UiModule[]>([]);
  const [moduleFilter, setModuleFilter] = useState("");
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<UiPage | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});
  const [message, setMessage] = useState("");

  const flash = (t: string) => { setMessage(t); setTimeout(() => setMessage(""), 2500); };

  const loadModules = async () => {
    const res = await wharttestService.uiModules.list({ projectId });
    if (res.ok) setModules(res.data?.items || []);
  };
  const load = useCallback(async () => {
    setLoading(true);
    const res = await wharttestService.uiPages.list({ projectId, moduleId: moduleFilter || undefined });
    if (res.ok) setItems(res.data?.items || []);
    else flash(res.error || "加载失败");
    setLoading(false);
  }, [projectId, moduleFilter]);

  useEffect(() => { void loadModules(); }, [projectId]);
  useEffect(() => { void load(); }, [load]);

  const openNew = () => {
    setEditing(null);
    setForm({ name: "", url: "", description: "", moduleId: moduleFilter });
    setShowForm(true);
  };
  const openEdit = (row: UiPage) => {
    setEditing(row);
    setForm({ name: row.name, url: row.url, description: row.description || "", moduleId: row.moduleId || "" });
    setShowForm(true);
  };
  const save = async () => {
    const payload = { projectId, name: form.name, url: form.url, description: form.description, moduleId: form.moduleId || "" };
    const res = editing ? await wharttestService.uiPages.update(editing.id, payload) : await wharttestService.uiPages.create(payload);
    if (!res.ok) { flash(res.error || "保存失败"); return; }
    flash(editing ? "已更新" : "已创建"); setShowForm(false); void load();
  };
  const del = async (row: UiPage) => {
    if (!await confirmAction({ title: "删除页面？", message: `即将删除“${row.name}”。`, confirmLabel: "确认删除" })) return;
    const res = await wharttestService.uiPages.remove(row.id);
    if (!res.ok) { flash(res.error || "删除失败"); return; }
    flash("已删除"); void load();
  };

  const moduleName = (id: string) => modules.find((m) => m.id === id)?.name || "—";

  return (
    <div className="h-full flex flex-col">
      {message && <div className="fixed bottom-4 right-4 z-50 px-4 py-2 rounded border border-accent/40 bg-bg-card text-sm shadow-xl">{message}</div>}
      <div className="flex items-center justify-between mb-3 shrink-0">
        <h2 className="text-sm font-semibold">页面管理 <span className="text-[10px] text-text-tertiary font-normal">({items.length})</span></h2>
        <div className="flex gap-2">
          <select value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)} className="bg-bg-elevated border border-border/60 rounded px-2 py-1.5 text-xs outline-none focus:border-accent">
            <option value="">全部模块</option>
            {modules.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <button onClick={() => void load()} className="btn-secondary !py-1.5 !px-2.5" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></button>
          <button onClick={openNew} className="btn-primary !py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 新建页面</button>
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-auto rounded-lg border border-border/60">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-bg-elevated/60 text-text-tertiary">
            <tr><th className="text-left px-3 py-2 font-medium border-b border-border/50">名称</th><th className="text-left px-3 py-2 font-medium border-b border-border/50">URL</th><th className="text-left px-3 py-2 font-medium border-b border-border/50">模块</th><th className="text-left px-3 py-2 font-medium border-b border-border/50">描述</th><th className="w-20 px-3 py-2 border-b border-border/50">操作</th></tr>
          </thead>
          <tbody>
            {items.map((row) => (
              <tr key={row.id} className="hover:bg-bg-elevated/40">
                <td className="px-3 py-2 border-b border-border/30">{row.name}</td>
                <td className="px-3 py-2 border-b border-border/30 font-mono text-text-secondary max-w-xs truncate">{row.url}</td>
                <td className="px-3 py-2 border-b border-border/30">{moduleName(row.moduleId)}</td>
                <td className="px-3 py-2 border-b border-border/30 text-text-secondary max-w-xs truncate">{row.description}</td>
                <td className="px-3 py-2 border-b border-border/30 whitespace-nowrap">
                  <button onClick={() => openEdit(row)} className="p-1 text-text-tertiary hover:text-accent" title="编辑"><Pencil className="w-3.5 h-3.5" /></button>
                  <button onClick={() => void del(row)} className="p-1 text-text-tertiary hover:text-danger" title="删除"><Trash2 className="w-3.5 h-3.5" /></button>
                </td>
              </tr>
            ))}
            {items.length === 0 && !loading && <tr><td colSpan={5} className="px-3 py-10 text-center text-text-tertiary">暂无页面</td></tr>}
          </tbody>
        </table>
      </div>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-lg border border-border bg-bg-card shadow-2xl">
            <div className="px-4 py-3 border-b border-border/60 font-semibold text-sm">{editing ? "编辑" : "新建"}页面</div>
            <div className="p-4 space-y-3">
              <label className="block"><span className="block text-xs text-text-secondary mb-1">名称</span><input value={form.name || ""} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent" /></label>
              <label className="block"><span className="block text-xs text-text-secondary mb-1">URL</span><input value={form.url || ""} onChange={(e) => setForm({ ...form, url: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs font-mono outline-none focus:border-accent" /></label>
              <label className="block"><span className="block text-xs text-text-secondary mb-1">所属模块</span>
                <select value={form.moduleId || ""} onChange={(e) => setForm({ ...form, moduleId: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent">
                  <option value="">（无）</option>
                  {modules.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select></label>
              <label className="block"><span className="block text-xs text-text-secondary mb-1">描述</span><textarea value={form.description || ""} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={3} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent" /></label>
            </div>
            <div className="px-4 py-3 border-t border-border/60 flex justify-end gap-2">
              <button onClick={() => setShowForm(false)} className="btn-secondary !py-1.5">取消</button>
              <button onClick={() => void save()} className="btn-primary !py-1.5">保存</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
