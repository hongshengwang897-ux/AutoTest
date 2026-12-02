import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw } from "lucide-react";
import { wharttestService } from "@/api/services";
import type { UiEnvConfig } from "@/types/wharttest";
import { confirmAction } from "@/components/ConfirmDialog";
import Modal from "@/components/ui/Modal";
import DataTable from "@/components/ui/DataTable";
import { toast } from "@/components/ui/Toast";
import { Field, TextInput, TextArea, Select, Checkbox, Button, PageHeader } from "@/components/ui/Form";

/** 环境配置管理 — baseURL / MySQL / 扩展配置（敏感字段后端自动脱敏） */
export default function EnvConfigsManage({ projectId }: { projectId: string }) {
  const [items, setItems] = useState<UiEnvConfig[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<UiEnvConfig | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});

  const load = useCallback(async () => {
    setLoading(true);
    const res = await wharttestService.uiEnvConfigs.list({ projectId });
    if (res.ok) setItems(res.data?.items || []);
    else toast.error(res.error || "加载失败");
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
    setSaving(true);
    try {
      const payload = {
        projectId, name: form.name, baseUrl: form.baseUrl, isDefault: !!form.isDefault, dbType: form.dbType,
        mysqlConfig: JSON.parse(form.mysqlConfig || "{}"), extraConfig: JSON.parse(form.extraConfig || "{}"),
      };
      const res = editing ? await wharttestService.uiEnvConfigs.update(editing.id, payload) : await wharttestService.uiEnvConfigs.create(payload);
      if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      toast.success(editing ? "已更新" : "已创建"); setShowForm(false); void load();
    } catch { toast.error("JSON 字段格式错误，请检查"); } finally { setSaving(false); }
  };
  const del = async (row: UiEnvConfig) => {
    if (!await confirmAction({ title: "删除环境配置？", message: `即将删除“${row.name}”。`, confirmLabel: "确认删除" })) return;
    const res = await wharttestService.uiEnvConfigs.remove(row.id);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("已删除"); void load();
  };

  return (
    <div className="h-full flex flex-col">
      <PageHeader
        title="环境配置"
        count={items.length}
        actions={
          <>
            <Button variant="secondary" onClick={() => void load()} className="!py-1.5 !px-2.5" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></Button>
            <Button onClick={openNew} className="!py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 新建</Button>
          </>
        }
      />
      <DataTable
        columns={[
          { key: "name", title: "名称" },
          { key: "baseUrl", title: "Base URL", render: (r) => <span className="block max-w-xs truncate font-mono text-text-secondary">{r.baseUrl}</span> },
          { key: "dbType", title: "DB 类型", render: (r) => r.dbType || "—" },
          { key: "isDefault", title: "默认", render: (r) => (r.isDefault ? "是" : "否") },
        ]}
        rows={items}
        loading={loading}
        emptyText="暂无环境配置"
        emptyHint="点击右上角「新建」开始"
        rowActions={(r) => (
          <>
            <button onClick={() => openEdit(r)} className="p-1 text-text-tertiary hover:text-accent" title="编辑"><Pencil className="w-3.5 h-3.5" /></button>
            <button onClick={() => void del(r)} className="p-1 text-text-tertiary hover:text-danger" title="删除"><Trash2 className="w-3.5 h-3.5" /></button>
          </>
        )}
      />

      <Modal
        open={showForm}
        title={(editing ? "编辑" : "新建") + "环境配置"}
        onClose={() => setShowForm(false)}
        width="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowForm(false)}>取消</Button>
            <Button loading={saving} onClick={() => void save()}>保存</Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="名称"><TextInput value={form.name || ""} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="DB 类型">
              <Select value={form.dbType || "mysql"} onChange={(e) => setForm({ ...form, dbType: e.target.value })}>
                {["mysql", "postgres", "sqlite"].map((t) => <option key={t} value={t}>{t}</option>)}
              </Select>
            </Field>
          </div>
          <Field label="Base URL"><TextInput className="font-mono" value={form.baseUrl || ""} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} /></Field>
          <Checkbox label="设为默认环境" checked={!!form.isDefault} onChange={(e) => setForm({ ...form, isDefault: e.target.checked })} />
          <Field label="MySQL 配置（JSON）"><TextArea rows={5} value={form.mysqlConfig || ""} onChange={(e) => setForm({ ...form, mysqlConfig: e.target.value })} placeholder='{"host":"...","password":"..."}' /></Field>
          <Field label="扩展配置（JSON，password/token/secret 键运行时自动脱敏）"><TextArea rows={3} value={form.extraConfig || ""} onChange={(e) => setForm({ ...form, extraConfig: e.target.value })} placeholder="{}" /></Field>
        </div>
      </Modal>
    </div>
  );
}

function safeStr(v: unknown): string {
  if (typeof v === "string") return v;
  try { return JSON.stringify(v ?? {}, null, 2); } catch { return "{}"; }
}
