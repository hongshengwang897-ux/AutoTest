import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw } from "lucide-react";
import { wharttestService } from "@/api/services";
import type { UiPage, UiModule } from "@/types/wharttest";
import { confirmAction } from "@/components/ConfirmDialog";
import Modal from "@/components/ui/Modal";
import DataTable from "@/components/ui/DataTable";
import { toast } from "@/components/ui/Toast";
import { Field, TextInput, TextArea, Select, Button, PageHeader } from "@/components/ui/Form";

/** 页面管理 — 被测页面的 URL 与归属模块 */
export default function PagesManage({ projectId }: { projectId: string }) {
  const [items, setItems] = useState<UiPage[]>([]);
  const [modules, setModules] = useState<UiModule[]>([]);
  const [moduleFilter, setModuleFilter] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<UiPage | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});

  const loadModules = async () => {
    const res = await wharttestService.uiModules.list({ projectId });
    if (res.ok) setModules(res.data?.items || []);
  };
  const load = useCallback(async () => {
    setLoading(true);
    const res = await wharttestService.uiPages.list({ projectId, moduleId: moduleFilter || undefined });
    if (res.ok) setItems(res.data?.items || []);
    else toast.error(res.error || "加载失败");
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
    setSaving(true);
    try {
      const payload = { projectId, name: form.name, url: form.url, description: form.description, moduleId: form.moduleId || "" };
      const res = editing ? await wharttestService.uiPages.update(editing.id, payload) : await wharttestService.uiPages.create(payload);
      if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      toast.success(editing ? "已更新" : "已创建"); setShowForm(false); void load();
    } finally {
      setSaving(false);
    }
  };
  const del = async (row: UiPage) => {
    if (!await confirmAction({ title: "删除页面？", message: `即将删除“${row.name}”。`, confirmLabel: "确认删除" })) return;
    const res = await wharttestService.uiPages.remove(row.id);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("已删除"); void load();
  };

  const moduleName = (id: string) => modules.find((m) => m.id === id)?.name || "—";

  return (
    <div className="h-full flex flex-col">
      <PageHeader
        title="页面管理"
        count={items.length}
        actions={
          <>
            <Select value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)} className="!py-1.5 !px-2">
              <option value="">全部模块</option>
              {modules.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Select>
            <Button variant="secondary" onClick={() => void load()} className="!py-1.5 !px-2.5" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></Button>
            <Button onClick={openNew} className="!py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 新建页面</Button>
          </>
        }
      />
      <DataTable
        columns={[
          { key: "name", title: "名称" },
          { key: "url", title: "URL", render: (r) => <span className="block max-w-xs truncate font-mono text-text-secondary">{r.url}</span> },
          { key: "module", title: "模块", render: (r) => moduleName(r.moduleId) },
          { key: "description", title: "描述", render: (r) => <span className="block max-w-xs truncate text-text-secondary">{r.description}</span> },
        ]}
        rows={items}
        loading={loading}
        emptyText="暂无页面"
        emptyHint="点击右上角「新建页面」开始"
        rowActions={(r) => (
          <>
            <button onClick={() => openEdit(r)} className="p-1 text-text-tertiary hover:text-accent" title="编辑"><Pencil className="w-3.5 h-3.5" /></button>
            <button onClick={() => void del(r)} className="p-1 text-text-tertiary hover:text-danger" title="删除"><Trash2 className="w-3.5 h-3.5" /></button>
          </>
        )}
      />

      <Modal
        open={showForm}
        title={(editing ? "编辑" : "新建") + "页面"}
        onClose={() => setShowForm(false)}
        width="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowForm(false)}>取消</Button>
            <Button loading={saving} onClick={() => void save()}>保存</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="名称"><TextInput value={form.name || ""} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="URL"><TextInput className="font-mono" value={form.url || ""} onChange={(e) => setForm({ ...form, url: e.target.value })} /></Field>
          <Field label="所属模块">
            <Select value={form.moduleId || ""} onChange={(e) => setForm({ ...form, moduleId: e.target.value })}>
              <option value="">（无）</option>
              {modules.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Select>
          </Field>
          <Field label="描述"><TextArea rows={3} value={form.description || ""} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
        </div>
      </Modal>
    </div>
  );
}
