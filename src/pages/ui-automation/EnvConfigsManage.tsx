import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw } from "lucide-react";
import { wharttestService } from "@/api/services";
import type { UiEnvConfig } from "@/types/wharttest";
import { confirmAction } from "@/components/ConfirmDialog";

/** 环境配置管理 — baseURL / MySQL / 扩展配置（敏感字段后端自动脱敏） */
export default function EnvConfigsManage({ projectId }: { projectId: string }) {
  const [items, setItems] = useState<UiEnvConfig[]>([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<UiEnvConfig | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});
  const [message, setMessage] = useState("");

  const flash = (t: string) => { setMessage(t); setTimeout(() => setMessage(""), 2500); };

  const load = useCallback(async () => {
    setLoading(true);
    const res = await wharttestService.uiEnvConfigs.list({ projectId });
    if (res.ok) setItems(res.data?.items || []);
    else flash(res.error || "加载失败");
    setLoading(false);
  }, [projectId]);

  useEffect(() => { void load(); }, [load]);

  const openNew = () => {
    setEditing(null);
    setForm({ name: "", baseUrl: "", isDefault: false, dbType: "mysql", mysqlConfig: "{}", extraConfig: "{}" });
    setShowForm(true);
  };
  const openEdit = (row: UiEnvConfig) => {
    setEditing(row);
    setForm({
      name: row.name, baseUrl: row.baseUrl, isDefault: !!row.isDefault, dbType: row.dbType || "mysql",
      mysqlConfig: safeStr(row.mysqlConfig), extraConfig: safeStr(row.extraConfig),
    });
    setShowForm(true);
  };
  const save = async () => {
    try {
      const payload = {
        projectId, name: form.name, baseUrl: form.baseUrl, isDefault: !!form.isDefault, dbType: form.dbType,
        mysqlConfig: JSON.parse(form.mysqlConfig || "{}"), extraConfig: JSON.parse(form.extraConfig || "{}"),
      };
      const res = editing ? await wharttestService.uiEnvConfigs.update(editing.id, payload) : await wharttestService.uiEnvConfigs.create(payload);
      if (!res.ok) { flash(res.error || "保存失败"); return; }
      flash(editing ? "已更新" : "已创建"); setShowForm(false); void load();
    } catch { flash("JSON 字段格式错误，请检查"); }
  };
  const del = async (row: UiEnvConfig) => {
    if (!await confirmAction({ title: "删除环境配置？", message: `即将删除“${row.name}”。`, confirmLabel: "确认删除" })) return;
    const res = await wharttestService.uiEnvConfigs.remove(row.id);
    if (!res.ok) { flash(res.error || "删除失败"); return; }
    flash("已删除"); void load();
  };

  return (
    <div className="h-full flex flex-col">
      {message && <div className="fixed bottom-4 right-4 z-50 px-4 py-2 rounded border border-accent/40 bg-bg-card text-sm shadow-xl">{message}</div>}
      <div className="flex items-center justify-between mb-3 shrink-0">
        <h2 className="text-sm font-semibold">环境配置 <span className="text-[10px] text-text-tertiary font-normal">({items.length})</span></h2>
        <div className="flex gap-2">
          <button onClick={() => void load()} className="btn-secondary !py-1.5 !px-2.5" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></button>
          <button onClick={openNew} className="btn-primary !py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 新建</button>
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-auto rounded-lg border border-border/60">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-bg-elevated/60 text-text-tertiary">
            <tr><th className="text-left px-3 py-2 font-medium border-b border-border/50">名称</th><th className="text-left px-3 py-2 font-medium border-b border-border/50">Base URL</th><th className="text-left px-3 py-2 font-medium border-b border-border/50">DB 类型</th><th className="text-left px-3 py-2 font-medium border-b border-border/50">默认</th><th className="w-20 px-3 py-2 border-b border-border/50">操作</th></tr>
          </thead>
          <tbody>
            {items.map((row) => (
              <tr key={row.id} className="hover:bg-bg-elevated/40">
                <td className="px-3 py-2 border-b border-border/30">{row.name}</td>
                <td className="px-3 py-2 border-b border-border/30 font-mono text-text-secondary max-w-xs truncate">{row.baseUrl}</td>
                <td className="px-3 py-2 border-b border-border/30">{row.dbType || "—"}</td>
                <td className="px-3 py-2 border-b border-border/30">{row.isDefault ? "是" : "否"}</td>
                <td className="px-3 py-2 border-b border-border/30 whitespace-nowrap">
                  <button onClick={() => openEdit(row)} className="p-1 text-text-tertiary hover:text-accent" title="编辑"><Pencil className="w-3.5 h-3.5" /></button>
                  <button onClick={() => void del(row)} className="p-1 text-text-tertiary hover:text-danger" title="删除"><Trash2 className="w-3.5 h-3.5" /></button>
                </td>
              </tr>
            ))}
            {items.length === 0 && !loading && <tr><td colSpan={5} className="px-3 py-10 text-center text-text-tertiary">暂无环境配置</td></tr>}
          </tbody>
        </table>
      </div>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-lg rounded-lg border border-border bg-bg-card shadow-2xl">
            <div className="px-4 py-3 border-b border-border/60 font-semibold text-sm">{editing ? "编辑" : "新建"}环境配置</div>
            <div className="p-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="block"><span className="block text-xs text-text-secondary mb-1">名称</span><input value={form.name || ""} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent" /></label>
                <label className="block"><span className="block text-xs text-text-secondary mb-1">DB 类型</span>
                  <select value={form.dbType || "mysql"} onChange={(e) => setForm({ ...form, dbType: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent">
                    {["mysql", "postgres", "sqlite"].map((t) => <option key={t} value={t} className="bg-bg-card">{t}</option>)}
                  </select></label>
              </div>
              <label className="block"><span className="block text-xs text-text-secondary mb-1">Base URL</span><input value={form.baseUrl || ""} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs font-mono outline-none focus:border-accent" /></label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={!!form.isDefault} onChange={(e) => setForm({ ...form, isDefault: e.target.checked })} className="accent-accent" /><span className="text-xs text-text-secondary">设为默认环境</span></label>
              <label className="block"><span className="block text-xs text-text-secondary mb-1">MySQL 配置（JSON）</span><textarea value={form.mysqlConfig || ""} onChange={(e) => setForm({ ...form, mysqlConfig: e.target.value })} rows={5} placeholder='{"host":"...","password":"..."}' className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs font-mono outline-none focus:border-accent" /></label>
              <label className="block"><span className="block text-xs text-text-secondary mb-1">扩展配置（JSON，password/token/secret 键运行时自动脱敏）</span><textarea value={form.extraConfig || ""} onChange={(e) => setForm({ ...form, extraConfig: e.target.value })} rows={3} placeholder="{}" className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs font-mono outline-none focus:border-accent" /></label>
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

function safeStr(v: unknown): string {
  if (typeof v === "string") return v;
  try { return JSON.stringify(v ?? {}, null, 2); } catch { return "{}"; }
}
