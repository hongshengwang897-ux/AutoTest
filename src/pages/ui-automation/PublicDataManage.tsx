import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw } from "lucide-react";
import { wharttestService } from "@/api/services";
import type { UiPublicData } from "@/types/wharttest";
import { confirmAction } from "@/components/ConfirmDialog";

const TYPE_LABELS: Record<number, string> = { 0: "文本", 1: "数字", 2: "JSON", 3: "其他" };

const TYPES = [
  { value: "0", label: "文本" },
  { value: "1", label: "数字" },
  { value: "2", label: "JSON" },
  { value: "3", label: "其他" },
];

/** 公共数据管理 — 可被用例引用的全局键值 */
export default function PublicDataManage({ projectId }: { projectId: string }) {
  const [items, setItems] = useState<UiPublicData[]>([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<UiPublicData | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});
  const [message, setMessage] = useState("");

  const flash = (t: string) => { setMessage(t); setTimeout(() => setMessage(""), 2500); };

  const load = useCallback(async () => {
    setLoading(true);
    const res = await wharttestService.uiPublicData.list({ projectId });
    if (res.ok) setItems(res.data?.items || []);
    else flash(res.error || "加载失败");
    setLoading(false);
  }, [projectId]);

  useEffect(() => { void load(); }, [load]);

  const openNew = () => { setEditing(null); setForm({ type: "0", key: "", value: "", isEnabled: true }); setShowForm(true); };
  const openEdit = (row: UiPublicData) => {
    setEditing(row);
    setForm({ type: String(row.type ?? 0), key: row.key, value: row.value, isEnabled: !!row.isEnabled });
    setShowForm(true);
  };
  const save = async () => {
    const payload = { projectId, type: Number(form.type), key: form.key, value: form.value, isEnabled: !!form.isEnabled } as any;
    const res = editing ? await wharttestService.uiPublicData.update(editing.id, payload) : await wharttestService.uiPublicData.create(payload);
    if (!res.ok) { flash(res.error || "保存失败"); return; }
    flash(editing ? "已更新" : "已创建"); setShowForm(false); void load();
  };
  const del = async (row: UiPublicData) => {
    if (!await confirmAction({ title: "删除公共数据？", message: `即将删除“${row.key}”。`, confirmLabel: "确认删除" })) return;
    const res = await wharttestService.uiPublicData.remove(row.id);
    if (!res.ok) { flash(res.error || "删除失败"); return; }
    flash("已删除"); void load();
  };

  return (
    <div className="h-full flex flex-col">
      {message && <div className="fixed bottom-4 right-4 z-50 px-4 py-2 rounded border border-accent/40 bg-bg-card text-sm shadow-xl">{message}</div>}
      <div className="flex items-center justify-between mb-3 shrink-0">
        <h2 className="text-sm font-semibold">公共数据 <span className="text-[10px] text-text-tertiary font-normal">({items.length})</span></h2>
        <div className="flex gap-2">
          <button onClick={() => void load()} className="btn-secondary !py-1.5 !px-2.5" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></button>
          <button onClick={openNew} className="btn-primary !py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 新建</button>
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-auto rounded-lg border border-border/60">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-bg-elevated/60 text-text-tertiary">
            <tr><th className="text-left px-3 py-2 font-medium border-b border-border/50">键</th><th className="text-left px-3 py-2 font-medium border-b border-border/50">类型</th><th className="text-left px-3 py-2 font-medium border-b border-border/50">值</th><th className="text-left px-3 py-2 font-medium border-b border-border/50">启用</th><th className="w-20 px-3 py-2 border-b border-border/50">操作</th></tr>
          </thead>
          <tbody>
            {items.map((row) => (
              <tr key={row.id} className="hover:bg-bg-elevated/40">
                <td className="px-3 py-2 border-b border-border/30 font-mono">{row.key}</td>
                <td className="px-3 py-2 border-b border-border/30">{TYPE_LABELS[row.type] ?? row.type}</td>
                <td className="px-3 py-2 border-b border-border/30 max-w-xs truncate font-mono text-text-secondary">{row.value}</td>
                <td className="px-3 py-2 border-b border-border/30">{row.isEnabled ? "是" : "否"}</td>
                <td className="px-3 py-2 border-b border-border/30 whitespace-nowrap">
                  <button onClick={() => openEdit(row)} className="p-1 text-text-tertiary hover:text-accent" title="编辑"><Pencil className="w-3.5 h-3.5" /></button>
                  <button onClick={() => void del(row)} className="p-1 text-text-tertiary hover:text-danger" title="删除"><Trash2 className="w-3.5 h-3.5" /></button>
                </td>
              </tr>
            ))}
            {items.length === 0 && !loading && <tr><td colSpan={5} className="px-3 py-10 text-center text-text-tertiary">暂无公共数据</td></tr>}
          </tbody>
        </table>
      </div>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-lg border border-border bg-bg-card shadow-2xl">
            <div className="px-4 py-3 border-b border-border/60 font-semibold text-sm">{editing ? "编辑" : "新建"}公共数据</div>
            <div className="p-4 space-y-3">
              <label className="block"><span className="block text-xs text-text-secondary mb-1">类型</span>
                <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent">
                  {TYPES.map((o) => <option key={o.value} value={o.value} className="bg-bg-card">{o.label}</option>)}
                </select></label>
              <label className="block"><span className="block text-xs text-text-secondary mb-1">键</span><input value={form.key || ""} onChange={(e) => setForm({ ...form, key: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs font-mono outline-none focus:border-accent" /></label>
              <label className="block"><span className="block text-xs text-text-secondary mb-1">值</span><textarea value={form.value || ""} onChange={(e) => setForm({ ...form, value: e.target.value })} rows={4} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs font-mono outline-none focus:border-accent" /></label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={!!form.isEnabled} onChange={(e) => setForm({ ...form, isEnabled: e.target.checked })} className="accent-accent" /><span className="text-xs text-text-secondary">启用</span></label>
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
