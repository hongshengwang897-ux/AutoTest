import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw } from "lucide-react";
import { confirmAction } from "@/components/ConfirmDialog";

export interface CrudColumn<T> {
  key: keyof T & string;
  label: string;
  render?: (row: T) => React.ReactNode;
}

export interface CrudField {
  key: string;
  label: string;
  type?: "text" | "textarea" | "number" | "checkbox" | "select";
  options?: { value: string; label: string }[];
  placeholder?: string;
}

interface SimpleCrudPageProps<T extends { id: string }> {
  title: string;
  columns: CrudColumn<T>[];
  fields: CrudField[];
  list: (params: { projectId: string }) => Promise<{ ok: boolean; data?: { items: T[] }; error?: string }>;
  create: (data: any) => Promise<{ ok: boolean; error?: string }>;
  update: (id: string, data: any) => Promise<{ ok: boolean; error?: string }>;
  remove: (id: string) => Promise<{ ok: boolean; error?: string }>;
  projectId: string;
  emptyHint?: string;
}

/** 通用 CRUD 表格页面：4 个管理页共用，减少重复代码 */
export default function SimpleCrudPage<T extends { id: string }>({
  title, columns, fields, list, create, update, remove, projectId, emptyHint,
}: SimpleCrudPageProps<T>) {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<T | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});
  const [message, setMessage] = useState<string>("");

  const flash = (text: string) => { setMessage(text); setTimeout(() => setMessage(""), 2500); };

  const load = useCallback(async () => {
    setLoading(true);
    const res = await list({ projectId });
    if (res.ok) setItems(res.data?.items || []);
    else flash(res.error || "加载失败");
    setLoading(false);
  }, [list, projectId]);

  useEffect(() => { void load(); }, [load]);

  const openNew = () => {
    setEditing(null);
    setForm(Object.fromEntries(fields.map((f) => [f.key, f.type === "checkbox" ? false : ""])));
    setShowForm(true);
  };
  const openEdit = (row: T) => {
    setEditing(row);
    setForm(Object.fromEntries(fields.map((f) => [f.key, (row as any)[f.key] ?? (f.type === "checkbox" ? false : "")])));
    setShowForm(true);
  };
  const save = async () => {
    const payload = { ...form, projectId };
    const res = editing ? await update(editing.id, payload) : await create(payload);
    if (!res.ok) { flash(res.error || "保存失败"); return; }
    flash(editing ? "已更新" : "已创建");
    setShowForm(false);
    void load();
  };
  const del = async (row: T) => {
    if (!await confirmAction({ title: `删除${title}？`, message: `即将删除“${(row as any).name || row.id}”。`, confirmLabel: "确认删除" })) return;
    const res = await remove(row.id);
    if (!res.ok) { flash(res.error || "删除失败"); return; }
    flash("已删除");
    void load();
  };

  return (
    <div className="h-full flex flex-col">
      {message && <div className="fixed bottom-4 right-4 z-50 px-4 py-2 rounded border border-accent/40 bg-bg-card text-sm shadow-xl">{message}</div>}
      <div className="flex items-center justify-between mb-3 shrink-0">
        <h2 className="text-sm font-semibold">{title} <span className="text-[10px] text-text-tertiary font-normal">({items.length})</span></h2>
        <div className="flex gap-2">
          <button onClick={() => void load()} className="btn-secondary !py-1.5 !px-2.5" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></button>
          <button onClick={openNew} className="btn-primary !py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 新建</button>
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-auto rounded-lg border border-border/60">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-bg-elevated/60 text-text-tertiary">
            <tr>{columns.map((c) => <th key={c.key} className="text-left px-3 py-2 font-medium border-b border-border/50">{c.label}</th>)}<th className="w-20 px-3 py-2 border-b border-border/50">操作</th></tr>
          </thead>
          <tbody>
            {items.map((row) => (
              <tr key={row.id} className="hover:bg-bg-elevated/40">
                {columns.map((c) => <td key={c.key} className="px-3 py-2 border-b border-border/30">{c.render ? c.render(row) : String((row as any)[c.key] ?? "")}</td>)}
                <td className="px-3 py-2 border-b border-border/30 whitespace-nowrap">
                  <button onClick={() => openEdit(row)} className="p-1 text-text-tertiary hover:text-accent" title="编辑"><Pencil className="w-3.5 h-3.5" /></button>
                  <button onClick={() => void del(row)} className="p-1 text-text-tertiary hover:text-danger" title="删除"><Trash2 className="w-3.5 h-3.5" /></button>
                </td>
              </tr>
            ))}
            {items.length === 0 && !loading && <tr><td colSpan={columns.length + 1} className="px-3 py-10 text-center text-text-tertiary">{emptyHint || "暂无数据"}</td></tr>}
          </tbody>
        </table>
      </div>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-lg rounded-lg border border-border bg-bg-card shadow-2xl">
            <div className="px-4 py-3 border-b border-border/60 font-semibold text-sm">{editing ? "编辑" : "新建"}{title}</div>
            <div className="p-4 space-y-3 max-h-[65vh] overflow-auto">
              {fields.map((f) => (
                <label key={f.key} className="block">
                  <span className="block text-xs text-text-secondary mb-1">{f.label}</span>
                  {f.type === "textarea" ? (
                    <textarea value={form[f.key] ?? ""} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} placeholder={f.placeholder} rows={5} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs font-mono outline-none focus:border-accent" />
                  ) : f.type === "checkbox" ? (
                    <input type="checkbox" checked={!!form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.checked })} className="accent-accent" />
                  ) : f.type === "select" ? (
                    <select value={form[f.key] ?? ""} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent">
                      {(f.options || []).map((o) => <option key={o.value} value={o.value} className="bg-bg-card">{o.label}</option>)}
                    </select>
                  ) : (
                    <input type={f.type === "number" ? "number" : "text"} value={form[f.key] ?? ""} onChange={(e) => setForm({ ...form, [f.key]: f.type === "number" ? Number(e.target.value) : e.target.value })} placeholder={f.placeholder} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent" />
                  )}
                </label>
              ))}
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
