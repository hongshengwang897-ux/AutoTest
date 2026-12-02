import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw, HeartPulse } from "lucide-react";
import { wharttestService } from "@/api/services";
import type { Actuator } from "@/types/wharttest";
import { confirmAction } from "@/components/ConfirmDialog";

/** 执行器管理 — 注册/心跳/能力/并发槽位 */
export default function ActuatorsManage({ projectId }: { projectId: string }) {
  const [items, setItems] = useState<Actuator[]>([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<Actuator | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});
  const [message, setMessage] = useState("");

  const flash = (t: string) => { setMessage(t); setTimeout(() => setMessage(""), 2500); };

  const load = useCallback(async () => {
    setLoading(true);
    const res = await wharttestService.uiActuators.list({ projectId });
    if (res.ok) setItems(res.data?.items || []);
    else flash(res.error || "加载失败");
    setLoading(false);
  }, [projectId]);

  useEffect(() => { void load(); }, [load]);

  const openNew = () => {
    setEditing(null);
    setForm({ name: "", defaultBrowser: "chromium", supportedBrowsers: '["chromium"]', supportsHeaded: true, supportsHeadless: true, maxSlots: 1, isOpen: true, labels: "[]", os: "", version: "" });
    setShowForm(true);
  };
  const openEdit = (row: Actuator) => {
    setEditing(row);
    setForm({
      name: row.name, defaultBrowser: row.defaultBrowser, supportedBrowsers: safeStr(row.supportedBrowsers),
      supportsHeaded: !!row.supportsHeaded, supportsHeadless: !!row.supportsHeadless,
      maxSlots: row.maxSlots, isOpen: !!row.isOpen, labels: safeStr(row.labels), os: row.os || "", version: row.version || "",
    });
    setShowForm(true);
  };
  const save = async () => {
    try {
      const payload = {
        projectId, name: form.name, defaultBrowser: form.defaultBrowser,
        supportedBrowsers: JSON.parse(form.supportedBrowsers || "[]"),
        supportsHeaded: !!form.supportsHeaded, supportsHeadless: !!form.supportsHeadless,
        maxSlots: Number(form.maxSlots) || 0, isOpen: !!form.isOpen,
        labels: JSON.parse(form.labels || "[]"), os: form.os, version: form.version,
      };
      const res = editing ? await wharttestService.uiActuators.update(editing.id, payload) : await wharttestService.uiActuators.create(payload);
      if (!res.ok) { flash(res.error || "保存失败"); return; }
      flash(editing ? "已更新" : "已创建"); setShowForm(false); void load();
    } catch { flash("JSON 字段格式错误，请检查"); }
  };
  const del = async (row: Actuator) => {
    if (!await confirmAction({ title: "删除执行器？", message: `即将删除“${row.name}”。`, confirmLabel: "确认删除" })) return;
    const res = await wharttestService.uiActuators.remove(row.id);
    if (!res.ok) { flash(res.error || "删除失败"); return; }
    flash("已删除"); void load();
  };
  const heartbeat = async (row: Actuator) => {
    const res = await wharttestService.actuatorHeartbeat(row.id, { busySlots: Number(row.busySlots) || 0 });
    flash(res.ok ? "心跳已上报" : res.error || "心跳失败");
    void load();
  };

  return (
    <div className="h-full flex flex-col">
      {message && <div className="fixed bottom-4 right-4 z-50 px-4 py-2 rounded border border-accent/40 bg-bg-card text-sm shadow-xl">{message}</div>}
      <div className="flex items-center justify-between mb-3 shrink-0">
        <h2 className="text-sm font-semibold">执行器 <span className="text-[10px] text-text-tertiary font-normal">({items.length})</span></h2>
        <div className="flex gap-2">
          <button onClick={() => void load()} className="btn-secondary !py-1.5 !px-2.5" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></button>
          <button onClick={openNew} className="btn-primary !py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 注册</button>
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-auto rounded-lg border border-border/60">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-bg-elevated/60 text-text-tertiary">
            <tr>
              <th className="text-left px-3 py-2 font-medium border-b border-border/50">名称</th>
              <th className="text-left px-3 py-2 font-medium border-b border-border/50">默认浏览器</th>
              <th className="text-left px-3 py-2 font-medium border-b border-border/50">最大/忙时</th>
              <th className="text-left px-3 py-2 font-medium border-b border-border/50">可用</th>
              <th className="text-left px-3 py-2 font-medium border-b border-border/50">最近心跳</th>
              <th className="text-left px-3 py-2 font-medium border-b border-border/50">OS</th>
              <th className="text-left px-3 py-2 font-medium border-b border-border/50">标签</th>
              <th className="w-24 px-3 py-2 border-b border-border/50">操作</th>
            </tr>
          </thead>
          <tbody>
            {items.map((row) => {
              const max = Number(row.maxSlots) || 0;
              const busy = Number(row.busySlots) || 0;
              const available = Math.max(0, max - busy);
              return (
                <tr key={row.id} className="hover:bg-bg-elevated/40">
                  <td className="px-3 py-2 border-b border-border/30">{row.name}</td>
                  <td className="px-3 py-2 border-b border-border/30 font-mono">{row.defaultBrowser}</td>
                  <td className="px-3 py-2 border-b border-border/30 font-mono">{max}/{busy}</td>
                  <td className="px-3 py-2 border-b border-border/30">
                    <span className={available > 0 ? "text-accent" : "text-text-tertiary"}>{available}</span>
                  </td>
                  <td className="px-3 py-2 border-b border-border/30 text-text-secondary">{row.lastHeartbeat || "—"}</td>
                  <td className="px-3 py-2 border-b border-border/30">{row.os || "—"}</td>
                  <td className="px-3 py-2 border-b border-border/30 font-mono text-text-secondary">{Array.isArray(row.labels) ? row.labels.join(", ") : "—"}</td>
                  <td className="px-3 py-2 border-b border-border/30 whitespace-nowrap">
                    <button onClick={() => void heartbeat(row)} className="p-1 text-text-tertiary hover:text-accent" title="心跳"><HeartPulse className="w-3.5 h-3.5" /></button>
                    <button onClick={() => openEdit(row)} className="p-1 text-text-tertiary hover:text-accent" title="编辑"><Pencil className="w-3.5 h-3.5" /></button>
                    <button onClick={() => void del(row)} className="p-1 text-text-tertiary hover:text-danger" title="删除"><Trash2 className="w-3.5 h-3.5" /></button>
                  </td>
                </tr>
              );
            })}
            {items.length === 0 && !loading && <tr><td colSpan={8} className="px-3 py-10 text-center text-text-tertiary">暂无执行器</td></tr>}
          </tbody>
        </table>
      </div>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-lg rounded-lg border border-border bg-bg-card shadow-2xl">
            <div className="px-4 py-3 border-b border-border/60 font-semibold text-sm">{editing ? "编辑" : "注册"}执行器</div>
            <div className="p-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="block"><span className="block text-xs text-text-secondary mb-1">名称</span><input value={form.name || ""} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent" /></label>
                <label className="block"><span className="block text-xs text-text-secondary mb-1">默认浏览器</span>
                  <select value={form.defaultBrowser || "chromium"} onChange={(e) => setForm({ ...form, defaultBrowser: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent">
                    {["chromium", "firefox", "webkit"].map((b) => <option key={b} value={b} className="bg-bg-card">{b}</option>)}
                  </select></label>
              </div>
              <label className="block"><span className="block text-xs text-text-secondary mb-1">支持的浏览器（JSON 数组）</span><textarea value={form.supportedBrowsers || ""} onChange={(e) => setForm({ ...form, supportedBrowsers: e.target.value })} rows={2} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs font-mono outline-none focus:border-accent" /></label>
              <div className="grid grid-cols-3 gap-3">
                <label className="block"><span className="block text-xs text-text-secondary mb-1">最大并发</span><input type="number" value={form.maxSlots ?? 1} onChange={(e) => setForm({ ...form, maxSlots: Number(e.target.value) })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent" /></label>
                <label className="block"><span className="block text-xs text-text-secondary mb-1">OS</span><input value={form.os || ""} onChange={(e) => setForm({ ...form, os: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent" /></label>
                <label className="block"><span className="block text-xs text-text-secondary mb-1">版本</span><input value={form.version || ""} onChange={(e) => setForm({ ...form, version: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent" /></label>
              </div>
              <label className="block"><span className="block text-xs text-text-secondary mb-1">标签（JSON 数组）</span><textarea value={form.labels || ""} onChange={(e) => setForm({ ...form, labels: e.target.value })} rows={2} placeholder='["linux","gpu"]' className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs font-mono outline-none focus:border-accent" /></label>
              <div className="flex gap-6">
                <label className="flex items-center gap-2"><input type="checkbox" checked={!!form.supportsHeaded} onChange={(e) => setForm({ ...form, supportsHeaded: e.target.checked })} className="accent-accent" /><span className="text-xs text-text-secondary">支持有头</span></label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={!!form.supportsHeadless} onChange={(e) => setForm({ ...form, supportsHeadless: e.target.checked })} className="accent-accent" /><span className="text-xs text-text-secondary">支持无头</span></label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={!!form.isOpen} onChange={(e) => setForm({ ...form, isOpen: e.target.checked })} className="accent-accent" /><span className="text-xs text-text-secondary">开放接单</span></label>
              </div>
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
  try { return JSON.stringify(v ?? [], null, 2); } catch { return "[]"; }
}
