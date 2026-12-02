import { useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw, Link2 } from "lucide-react";
import ModuleTree from "@/components/ModuleTree";
import { wharttestService } from "@/api/services";
import type { ApiInterface, ApiModule } from "@/types/wharttest";
import { confirmAction } from "@/components/ConfirmDialog";
import Modal from "@/components/ui/Modal";
import DataTable, { type Column } from "@/components/ui/DataTable";
import { PageHeader, Field, TextInput, TextArea, Select, Button } from "@/components/ui/Form";
import { toast } from "@/components/ui/Toast";

/** 页签 1：接口管理 — 左侧模块树 + 右侧接口定义 CRUD */
export default function InterfaceManage({ projectId }: { projectId: string }) {
  const [modules, setModules] = useState<ApiModule[]>([]);
  const [selectedModuleId, setSelectedModuleId] = useState("");
  const [items, setItems] = useState<ApiInterface[]>([]);
  const [editing, setEditing] = useState<ApiInterface | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);

  const loadModules = async () => {
    const res = await wharttestService.apiModules.list({ projectId });
    if (res.ok) setModules(res.data.items);
  };
  const loadItems = async () => {
    const res = await wharttestService.apiInterfaces.list({ projectId, moduleId: selectedModuleId || undefined });
    if (res.ok) setItems(res.data.items);
    else toast.error(res.error || "加载接口失败");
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
    setSaving(true);
    try {
      const payload = {
        ...form, projectId, moduleId: form.moduleId || selectedModuleId,
        headers: JSON.parse(form.headers || "[]"), params: JSON.parse(form.params || "[]"),
        pathParams: JSON.parse(form.pathParams || "[]"), body: JSON.parse(form.body || "{}"),
        sqlParams: JSON.parse(form.sqlParams || "[]"), constraints: JSON.parse(form.constraints || "{}"),
      };
      const res = editing ? await wharttestService.apiInterfaces.update(editing.id, payload) : await wharttestService.apiInterfaces.create(payload);
      if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      toast.success("已保存"); setShowForm(false); void loadItems();
    } catch { toast.error("JSON 字段格式错误，请检查"); }
    finally { setSaving(false); }
  };
  const del = async (row: ApiInterface) => {
    if (!await confirmAction({ title: "删除接口定义？", message: `即将删除“${row.name}”。`, confirmLabel: "确认删除" })) return;
    const res = await wharttestService.apiInterfaces.remove(row.id);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("已删除"); void loadItems();
  };
  const createModule = async (parentId: string, level: number) => {
    const name = window.prompt("新模块名称");
    if (!name?.trim()) return;
    const res = await wharttestService.apiModules.create({ projectId, name: name.trim(), parentId, level, sortOrder: modules.length + 1 });
    if (!res.ok) { toast.error(res.error || "创建模块失败"); return; }
    void loadModules();
  };
  const deleteModule = async (id: string) => {
    if (!await confirmAction({ title: "删除模块？", message: "将删除该模块（含子模块需逐个处理）。", confirmLabel: "确认删除" })) return;
    await wharttestService.apiModules.remove(id);
    if (selectedModuleId === id) setSelectedModuleId("");
    void loadModules();
  };

  const tableColumns: Column<ApiInterface>[] = [
    { key: "name", title: "名称" },
    { key: "type", title: "类型" },
    { key: "method", title: "方法", render: (r) => <span className="font-mono text-accent">{r.type === "http" ? r.method : "—"}</span> },
    { key: "url", title: "URL / SQL", render: (r) => <span className="font-mono text-text-secondary max-w-xs truncate block">{r.type === "http" ? r.url : r.sql}</span> },
    { key: "status", title: "状态", render: (r) => r.status || "—" },
  ];

  return (
    <div className="h-full flex gap-3">
      <aside className="w-56 shrink-0 rounded-lg border border-border/60 bg-bg-card p-2">
        <ModuleTree nodes={modules} selectedId={selectedModuleId} onSelect={(id) => setSelectedModuleId(id)} onCreate={(p, l) => void createModule(p, l)} onDelete={(id) => void deleteModule(id)} title="接口模块" />
        <button onClick={() => { setSelectedModuleId(""); void loadItems(); }} className="mt-2 w-full text-center text-[11px] text-text-tertiary hover:text-accent">显示全部接口</button>
      </aside>
      <section className="flex-1 min-w-0 flex flex-col">
        <PageHeader
          title="接口定义"
          count={items.length}
          actions={
            <>
              <Button variant="secondary" onClick={() => void loadItems()} title="刷新" className="!py-1.5 !px-2.5"><RefreshCw className="w-3.5 h-3.5" /></Button>
              <Button onClick={openNew} className="!py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 新建接口</Button>
            </>
          }
        />
        <DataTable
          columns={tableColumns}
          rows={items}
          rowActions={(row) => (
            <>
              <button onClick={() => openEdit(row)} className="p-1 text-text-tertiary hover:text-accent" title="编辑"><Pencil className="w-3.5 h-3.5" /></button>
              <button onClick={() => void del(row)} className="p-1 text-text-tertiary hover:text-danger" title="删除"><Trash2 className="w-3.5 h-3.5" /></button>
            </>
          )}
          emptyText="暂无接口定义，点击「新建接口」开始"
        />
      </section>

      <Modal
        open={showForm}
        title={`${editing ? "编辑" : "新建"}接口定义`}
        onClose={() => setShowForm(false)}
        width="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowForm(false)}>取消</Button>
            <Button onClick={() => void save()} loading={saving}>保存</Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="名称"><TextInput value={form.name || ""} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="类型">
            <Select value={form.type || "http"} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              <option value="http">HTTP</option>
              <option value="sql">SQL</option>
            </Select>
          </Field>
          {form.type !== "sql" && <>
            <Field label="方法">
              <Select value={form.method || "GET"} onChange={(e) => setForm({ ...form, method: e.target.value })}>
                {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => <option key={m}>{m}</option>)}
              </Select>
            </Field>
            <Field label="URL"><TextInput value={form.url || ""} onChange={(e) => setForm({ ...form, url: e.target.value })} className="font-mono" /></Field>
          </>}
          {form.type === "sql" && <>
            <Field label="SQL 方法"><TextInput value={form.sqlMethod || ""} onChange={(e) => setForm({ ...form, sqlMethod: e.target.value })} /></Field>
            <Field label="SQL 语句"><TextArea value={form.sql || ""} onChange={(e) => setForm({ ...form, sql: e.target.value })} rows={2} /></Field>
          </>}
          <Field label="状态"><TextInput value={form.status || ""} onChange={(e) => setForm({ ...form, status: e.target.value })} /></Field>
          <Field label="所属模块" hint="留空为根级"><TextInput value={form.moduleId || ""} onChange={(e) => setForm({ ...form, moduleId: e.target.value })} className="font-mono" placeholder="留空为根级" /></Field>
          {["headers", "params", "pathParams", "body", "constraints"].map((k) => (
            <label key={k} className="block col-span-2">
              <span className="mb-1.5 flex items-center gap-1 text-xs font-medium text-text-secondary"><Link2 className="w-3 h-3" />{k}（JSON）</span>
              <TextArea value={form[k] || ""} onChange={(e) => setForm({ ...form, [k]: e.target.value })} rows={2} />
            </label>
          ))}
        </div>
      </Modal>
    </div>
  );
}
