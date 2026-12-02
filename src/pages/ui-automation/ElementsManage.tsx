import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw } from "lucide-react";
import { wharttestService } from "@/api/services";
import type { UiElement, UiPage, LocatorType } from "@/types/wharttest";
import { confirmAction } from "@/components/ConfirmDialog";

export const LOCATOR_TYPES: { value: LocatorType; label: string }[] = [
  { value: "css", label: "CSS" },
  { value: "xpath", label: "XPath" },
  { value: "text", label: "文本" },
  { value: "role", label: "ARIA Role" },
  { value: "label", label: "Label" },
  { value: "placeholder", label: "Placeholder" },
  { value: "test_id", label: "Test ID" },
  { value: "id", label: "ID" },
  { value: "name", label: "Name 属性" },
];

/** 元素管理 — 主定位 + 2 备用定位 + 等待/iframe */
export default function ElementsManage({ projectId }: { projectId: string }) {
  const [items, setItems] = useState<UiElement[]>([]);
  const [pages, setPages] = useState<UiPage[]>([]);
  const [pageFilter, setPageFilter] = useState("");
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<UiElement | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});
  const [message, setMessage] = useState("");

  const flash = (t: string) => { setMessage(t); setTimeout(() => setMessage(""), 2500); };

  const loadPages = async () => {
    const res = await wharttestService.uiPages.list({ projectId });
    if (res.ok) setPages(res.data?.items || []);
  };
  const load = useCallback(async () => {
    setLoading(true);
    const res = await wharttestService.uiElements.list({ projectId, pageId: pageFilter || undefined });
    if (res.ok) setItems(res.data?.items || []);
    else flash(res.error || "加载失败");
    setLoading(false);
  }, [projectId, pageFilter]);

  useEffect(() => { void loadPages(); }, [projectId]);
  useEffect(() => { void load(); }, [load]);

  const emptyForm = (pageId: string) => ({
    pageId, name: "",
    locatorType: "css", locatorValue: "", locatorIndex: 0,
    backup1Type: "", backup1Value: "", backup1Index: 0,
    backup2Type: "", backup2Value: "", backup2Index: 0,
    waitTime: 0, isIframe: false, iframeLocator: "", description: "",
  });

  const openNew = () => { setEditing(null); setForm(emptyForm(pageFilter)); setShowForm(true); };
  const openEdit = (row: UiElement) => {
    setEditing(row);
    setForm({
      pageId: row.pageId || "", name: row.name,
      locatorType: row.locatorType || "css", locatorValue: row.locatorValue || "", locatorIndex: Number(row.locatorIndex) || 0,
      backup1Type: row.backup1Type || "", backup1Value: row.backup1Value || "", backup1Index: Number(row.backup1Index) || 0,
      backup2Type: row.backup2Type || "", backup2Value: row.backup2Value || "", backup2Index: Number(row.backup2Index) || 0,
      waitTime: Number(row.waitTime) || 0, isIframe: !!row.isIframe, iframeLocator: row.iframeLocator || "", description: row.description || "",
    });
    setShowForm(true);
  };
  const save = async () => {
    // isIframe 用 0/1 写入（SQLite INTEGER，避免布尔绑定问题）
    const payload = {
      projectId, pageId: form.pageId || "", name: form.name,
      locatorType: form.locatorType, locatorValue: form.locatorValue, locatorIndex: Number(form.locatorIndex) || 0,
      backup1Type: form.backup1Type || "", backup1Value: form.backup1Value || "", backup1Index: Number(form.backup1Index) || 0,
      backup2Type: form.backup2Type || "", backup2Value: form.backup2Value || "", backup2Index: Number(form.backup2Index) || 0,
      waitTime: Number(form.waitTime) || 0, isIframe: form.isIframe ? 1 : 0, iframeLocator: form.iframeLocator || "", description: form.description || "",
    } as any; // isIframe 以 0/1 写入 SQLite INTEGER 列
    const res = editing ? await wharttestService.uiElements.update(editing.id, payload) : await wharttestService.uiElements.create(payload);
    if (!res.ok) { flash(res.error || "保存失败"); return; }
    flash(editing ? "已更新" : "已创建"); setShowForm(false); void load();
  };
  const del = async (row: UiElement) => {
    if (!await confirmAction({ title: "删除元素？", message: `即将删除“${row.name}”。`, confirmLabel: "确认删除" })) return;
    const res = await wharttestService.uiElements.remove(row.id);
    if (!res.ok) { flash(res.error || "删除失败"); return; }
    flash("已删除"); void load();
  };

  const pageName = (id: string) => pages.find((p) => p.id === id)?.name || "—";
  const locLabel = (t: string, v: string) => (v ? `${t}:${v}` : "—");

  return (
    <div className="h-full flex flex-col">
      {message && <div className="fixed bottom-4 right-4 z-50 px-4 py-2 rounded border border-accent/40 bg-bg-card text-sm shadow-xl">{message}</div>}
      <div className="flex items-center justify-between mb-3 shrink-0">
        <h2 className="text-sm font-semibold">元素管理 <span className="text-[10px] text-text-tertiary font-normal">({items.length})</span></h2>
        <div className="flex gap-2">
          <select value={pageFilter} onChange={(e) => setPageFilter(e.target.value)} className="bg-bg-elevated border border-border/60 rounded px-2 py-1.5 text-xs outline-none focus:border-accent">
            <option value="">全部页面</option>
            {pages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button onClick={() => void load()} className="btn-secondary !py-1.5 !px-2.5" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></button>
          <button onClick={openNew} className="btn-primary !py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 新建元素</button>
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-auto rounded-lg border border-border/60">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-bg-elevated/60 text-text-tertiary">
            <tr><th className="text-left px-3 py-2 font-medium border-b border-border/50">名称</th><th className="text-left px-3 py-2 font-medium border-b border-border/50">页面</th><th className="text-left px-3 py-2 font-medium border-b border-border/50">主定位</th><th className="text-left px-3 py-2 font-medium border-b border-border/50">备用1</th><th className="text-left px-3 py-2 font-medium border-b border-border/50">备用2</th><th className="text-left px-3 py-2 font-medium border-b border-border/50">等待</th><th className="text-left px-3 py-2 font-medium border-b border-border/50">iframe</th><th className="w-20 px-3 py-2 border-b border-border/50">操作</th></tr>
          </thead>
          <tbody>
            {items.map((row) => (
              <tr key={row.id} className="hover:bg-bg-elevated/40">
                <td className="px-3 py-2 border-b border-border/30">{row.name}</td>
                <td className="px-3 py-2 border-b border-border/30">{pageName(row.pageId)}</td>
                <td className="px-3 py-2 border-b border-border/30 font-mono text-text-secondary max-w-[10rem] truncate">{locLabel(row.locatorType, row.locatorValue)}</td>
                <td className="px-3 py-2 border-b border-border/30 font-mono text-text-tertiary max-w-[8rem] truncate">{locLabel(row.backup1Type, row.backup1Value)}</td>
                <td className="px-3 py-2 border-b border-border/30 font-mono text-text-tertiary max-w-[8rem] truncate">{locLabel(row.backup2Type, row.backup2Value)}</td>
                <td className="px-3 py-2 border-b border-border/30">{row.waitTime}</td>
                <td className="px-3 py-2 border-b border-border/30">{row.isIframe ? "是" : "否"}</td>
                <td className="px-3 py-2 border-b border-border/30 whitespace-nowrap">
                  <button onClick={() => openEdit(row)} className="p-1 text-text-tertiary hover:text-accent" title="编辑"><Pencil className="w-3.5 h-3.5" /></button>
                  <button onClick={() => void del(row)} className="p-1 text-text-tertiary hover:text-danger" title="删除"><Trash2 className="w-3.5 h-3.5" /></button>
                </td>
              </tr>
            ))}
            {items.length === 0 && !loading && <tr><td colSpan={8} className="px-3 py-10 text-center text-text-tertiary">暂无元素</td></tr>}
          </tbody>
        </table>
      </div>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-2xl max-h-[90vh] rounded-lg border border-border bg-bg-card shadow-2xl flex flex-col">
            <div className="px-4 py-3 border-b border-border/60 font-semibold text-sm">{editing ? "编辑" : "新建"}元素</div>
            <div className="p-4 space-y-3 overflow-auto">
              <div className="grid grid-cols-2 gap-3">
                <label className="block"><span className="block text-xs text-text-secondary mb-1">名称</span><input value={form.name || ""} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent" /></label>
                <label className="block"><span className="block text-xs text-text-secondary mb-1">所属页面</span>
                  <select value={form.pageId || ""} onChange={(e) => setForm({ ...form, pageId: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent">
                    <option value="">（无）</option>
                    {pages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select></label>
              </div>

              {([["主定位", "locatorType", "locatorValue", "locatorIndex"], ["备用定位 1", "backup1Type", "backup1Value", "backup1Index"], ["备用定位 2", "backup2Type", "backup2Value", "backup2Index"]] as const).map(([label, tKey, vKey, iKey]) => (
                <fieldset key={tKey} className="border border-border/50 rounded p-3">
                  <legend className="text-xs text-text-secondary px-1">{label}</legend>
                  <div className="grid grid-cols-[10rem_1fr_5rem] gap-2">
                    <select value={form[tKey] || ""} onChange={(e) => setForm({ ...form, [tKey]: e.target.value })} className="bg-bg-elevated border border-border/60 rounded px-2 py-2 text-xs outline-none focus:border-accent">
                      <option value="">（类型）</option>
                      {LOCATOR_TYPES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                    <input value={form[vKey] || ""} onChange={(e) => setForm({ ...form, [vKey]: e.target.value })} placeholder="定位值" className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs font-mono outline-none focus:border-accent" />
                    <input type="number" value={form[iKey] ?? 0} onChange={(e) => setForm({ ...form, [iKey]: Number(e.target.value) })} placeholder="序号" title="定位序号（>0 时启用）" className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent" />
                  </div>
                </fieldset>
              ))}

              <div className="grid grid-cols-3 gap-3">
                <label className="block"><span className="block text-xs text-text-secondary mb-1">等待时间(s)</span><input type="number" value={form.waitTime ?? 0} onChange={(e) => setForm({ ...form, waitTime: Number(e.target.value) })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent" /></label>
                <label className="flex items-end gap-2 pb-2"><input type="checkbox" checked={!!form.isIframe} onChange={(e) => setForm({ ...form, isIframe: e.target.checked })} className="accent-accent" /><span className="text-xs text-text-secondary">在 iframe 内</span></label>
                <label className="block"><span className="block text-xs text-text-secondary mb-1">iframe 定位</span><input value={form.iframeLocator || ""} onChange={(e) => setForm({ ...form, iframeLocator: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs font-mono outline-none focus:border-accent" /></label>
              </div>
              <label className="block"><span className="block text-xs text-text-secondary mb-1">描述</span><textarea value={form.description || ""} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={2} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent" /></label>
            </div>
            <div className="px-4 py-3 border-t border-border/60 flex justify-end gap-2 shrink-0">
              <button onClick={() => setShowForm(false)} className="btn-secondary !py-1.5">取消</button>
              <button onClick={() => void save()} className="btn-primary !py-1.5">保存</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
