import { useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw, Link2 } from "lucide-react";
import ModuleTree from "@/components/ModuleTree";
import { wharttestService } from "@/api/services";
import type { ApiInterface, ApiModule } from "@/types/wharttest";
import { confirmAction } from "@/components/ConfirmDialog";

/** 页签 1：接口管理 — 左侧模块树 + 右侧接口定义 CRUD */
export default function InterfaceManage({ projectId }: { projectId: string }) {
  const [modules, setModules] = useState<ApiModule[]>([]);
  const [selectedModuleId, setSelectedModuleId] = useState("");
  const [items, setItems] = useState<ApiInterface[]>([]);
  const [editing, setEditing] = useState<ApiInterface | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});
  const [message, setMessage] = useState("");

  const flash = (t: string) => { setMessage(t); setTimeout(() => setMessage(""), 2500); };

  const loadModules = async () => {
    const res = await wharttestService.apiModules.list({ projectId });
    if (res.ok) setModules(res.data.items);
  };
  const loadItems = async () => {
    const res = await wharttestService.apiInterfaces.list({ projectId, moduleId: selectedModuleId || undefined });
    if (res.ok) setItems(res.data.items);
    else flash(res.error || "加载接口失败");
  };

  useEffect(() => { void loadModules(); }, [projectId]);
  useEffect(() => { void loadItems(); }, [projectId, selectedModuleId]);

  const openNew = () => {
    setEditing(null);
    setForm({ name: "", type: "http", method: "GET", url: "", status: "自测中", headers: "[]", params: "[]", pathParams: "[]", body: "{}", sqlMethod: "", sql: "", sqlParams: "[]", sqlSize: 0, constraints: "{}", moduleId: selectedModuleId });
    setShowForm(true);
  };
  const openEdit = (row: ApiInterface) => {
    setEditing(row);
    setForm({
      name: row.name, type: row.type, method: row.method, url: row.url, status: row.status,
      headers: JSON.stringify(row.headers, null, 2), params: JSON.stringify(row.params, null, 2),
      pathParams: JSON.stringify(row.pathParams, null, 2), body: JSON.stringify(row.body, null, 2),
      sqlMethod: row.sqlMethod, sql: row.sql, sqlParams: row.sqlParams, sqlSize: row.sqlSize,
      constraints: JSON.stringify(row.constraints, null, 2), moduleId: row.moduleId,
    });
    setShowForm(true);
  };
  const save = async () => {
    try {
      const payload = {
        ...form, projectId, moduleId: form.moduleId || selectedModuleId,
        headers: JSON.parse(form.headers || "[]"), params: JSON.parse(form.params || "[]"),
        pathParams: JSON.parse(form.pathParams || "[]"), body: JSON.parse(form.body || "{}"),
        sqlParams: JSON.parse(form.sqlParams || "[]"), constraints: JSON.parse(form.constraints || "{}"),
      };
      const res = editing ? await wharttestService.apiInterfaces.update(editing.id, payload) : await wharttestService.apiInterfaces.create(payload);
      if (!res.ok) { flash(res.error || "保存失败"); return; }
      flash("已保存"); setShowForm(false); void loadItems();
    } catch { flash("JSON 字段格式错误，请检查"); }
  };
  const del = async (row: ApiInterface) => {
    if (!await confirmAction({ title: "删除接口定义？", message: `即将删除“${row.name}”。`, confirmLabel: "确认删除" })) return;
    const res = await wharttestService.apiInterfaces.remove(row.id);
    if (!res.ok) { flash(res.error || "删除失败"); return; }
    flash("已删除"); void loadItems();
  };
  const createModule = async (parentId: string, level: number) => {
    const name = window.prompt("新模块名称");
    if (!name?.trim()) return;
    const res = await wharttestService.apiModules.create({ projectId, name: name.trim(), parentId, level, sortOrder: modules.length + 1 });
    if (!res.ok) { flash(res.error || "创建模块失败"); return; }
    void loadModules();
  };
  const deleteModule = async (id: string) => {
    if (!await confirmAction({ title: "删除模块？", message: "将删除该模块（含子模块需逐个处理）。", confirmLabel: "确认删除" })) return;
    await wharttestService.apiModules.remove(id);
    if (selectedModuleId === id) setSelectedModuleId("");
    void loadModules();
  };

  return (
    <div className="h-full flex gap-3">
      {message && <div className="fixed bottom-4 right-4 z-50 px-4 py-2 rounded border border-accent/40 bg-bg-card text-sm shadow-xl">{message}</div>}
      <aside className="w-56 shrink-0 rounded-lg border border-border/60 bg-bg-card p-2">
        <ModuleTree nodes={modules} selectedId={selectedModuleId} onSelect={(id) => setSelectedModuleId(id)} onCreate={(p, l) => void createModule(p, l)} onDelete={(id) => void deleteModule(id)} title="接口模块" />
        <button onClick={() => { setSelectedModuleId(""); void loadItems(); }} className="mt-2 w-full text-center text-[11px] text-text-tertiary hover:text-accent">显示全部接口</button>
      </aside>
      <section className="flex-1 min-w-0 flex flex-col">
        <div className="flex items-center justify-between mb-3 shrink-0">
          <h2 className="text-sm font-semibold">接口定义 <span className="text-[10px] text-text-tertiary font-normal">({items.length})</span></h2>
          <div className="flex gap-2">
            <button onClick={() => void loadItems()} className="btn-secondary !py-1.5 !px-2.5" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></button>
            <button onClick={openNew} className="btn-primary !py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 新建接口</button>
          </div>
        </div>
        <div className="flex-1 min-h-0 overflow-auto rounded-lg border border-border/60">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-bg-elevated/60 text-text-tertiary">
              <tr><th className="text-left px-3 py-2 font-medium">名称</th><th className="text-left px-3 py-2 font-medium">类型</th><th className="text-left px-3 py-2 font-medium">方法</th><th className="text-left px-3 py-2 font-medium">URL / SQL</th><th className="text-left px-3 py-2 font-medium">状态</th><th className="w-20 px-3 py-2">操作</th></tr>
            </thead>
            <tbody>
              {items.map((row) => (
                <tr key={row.id} className="hover:bg-bg-elevated/40">
                  <td className="px-3 py-2 border-b border-border/30">{row.name}</td>
                  <td className="px-3 py-2 border-b border-border/30">{row.type}</td>
                  <td className="px-3 py-2 border-b border-border/30 font-mono text-accent">{row.type === "http" ? row.method : "—"}</td>
                  <td className="px-3 py-2 border-b border-border/30 font-mono text-text-secondary max-w-xs truncate">{row.type === "http" ? row.url : row.sql}</td>
                  <td className="px-3 py-2 border-b border-border/30">{row.status || "—"}</td>
                  <td className="px-3 py-2 border-b border-border/30 whitespace-nowrap">
                    <button onClick={() => openEdit(row)} className="p-1 text-text-tertiary hover:text-accent" title="编辑"><Pencil className="w-3.5 h-3.5" /></button>
                    <button onClick={() => void del(row)} className="p-1 text-text-tertiary hover:text-danger" title="删除"><Trash2 className="w-3.5 h-3.5" /></button>
                  </td>
                </tr>
              ))}
              {items.length === 0 && <tr><td colSpan={6} className="px-3 py-10 text-center text-text-tertiary">暂无接口定义，点击「新建接口」开始</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-2xl max-h-[90vh] rounded-lg border border-border bg-bg-card shadow-2xl flex flex-col">
            <div className="px-4 py-3 border-b border-border/60 font-semibold text-sm">{editing ? "编辑" : "新建"}接口定义</div>
            <div className="p-4 space-y-3 overflow-auto grid grid-cols-2 gap-3">
              <label className="block"><span className="block text-xs text-text-secondary mb-1">名称</span><input value={form.name || ""} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent" /></label>
              <label className="block"><span className="block text-xs text-text-secondary mb-1">类型</span><select value={form.type || "http"} onChange={(e) => setForm({ ...form, type: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none"><option value="http">HTTP</option><option value="sql">SQL</option></select></label>
              {form.type !== "sql" && <><label className="block"><span className="block text-xs text-text-secondary mb-1">方法</span><select value={form.method || "GET"} onChange={(e) => setForm({ ...form, method: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none">{["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => <option key={m}>{m}</option>)}</select></label><label className="block"><span className="block text-xs text-text-secondary mb-1">URL</span><input value={form.url || ""} onChange={(e) => setForm({ ...form, url: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs font-mono outline-none focus:border-accent" /></label></>}
              {form.type === "sql" && <><label className="block"><span className="block text-xs text-text-secondary mb-1">SQL 方法</span><input value={form.sqlMethod || ""} onChange={(e) => setForm({ ...form, sqlMethod: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none" /></label><label className="block"><span className="block text-xs text-text-secondary mb-1">SQL 语句</span><textarea value={form.sql || ""} onChange={(e) => setForm({ ...form, sql: e.target.value })} rows={2} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs font-mono outline-none" /></label></>}
              <label className="block"><span className="block text-xs text-text-secondary mb-1">状态</span><input value={form.status || ""} onChange={(e) => setForm({ ...form, status: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none" /></label>
              <label className="block"><span className="block text-xs text-text-secondary mb-1">所属模块</span><input value={form.moduleId || ""} onChange={(e) => setForm({ ...form, moduleId: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs font-mono outline-none" placeholder="留空为根级" /></label>
              {["headers", "params", "pathParams", "body", "constraints"].map((k) => (
                <label key={k} className="block col-span-2"><span className="block text-xs text-text-secondary mb-1 flex items-center gap-1"><Link2 className="w-3 h-3" />{k}（JSON）</span><textarea value={form[k] || ""} onChange={(e) => setForm({ ...form, [k]: e.target.value })} rows={2} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs font-mono outline-none focus:border-accent" /></label>
              ))}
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
