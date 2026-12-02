import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw } from "lucide-react";
import { wharttestService } from "@/api/services";
import type { UiPublicData } from "@/types/wharttest";
import { confirmAction } from "@/components/ConfirmDialog";
import Modal from "@/components/ui/Modal";
import DataTable from "@/components/ui/DataTable";
import { toast } from "@/components/ui/Toast";
import { Field, TextInput, TextArea, Select, Checkbox, Button, PageHeader } from "@/components/ui/Form";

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
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<UiPublicData | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});

  const load = useCallback(async () => {
    setLoading(true);
    const res = await wharttestService.uiPublicData.list({ projectId });
    if (res.ok) setItems(res.data?.items || []);
    else toast.error(res.error || "加载失败");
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
    setSaving(true);
    try {
      const payload = { projectId, type: Number(form.type), key: form.key, value: form.value, isEnabled: !!form.isEnabled } as any;
      const res = editing ? await wharttestService.uiPublicData.update(editing.id, payload) : await wharttestService.uiPublicData.create(payload);
      if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      toast.success(editing ? "已更新" : "已创建"); setShowForm(false); void load();
    } finally {
      setSaving(false);
    }
  };
  const del = async (row: UiPublicData) => {
    if (!await confirmAction({ title: "删除公共数据？", message: `即将删除“${row.key}”。`, confirmLabel: "确认删除" })) return;
    const res = await wharttestService.uiPublicData.remove(row.id);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("已删除"); void load();
  };

  return (
    <div className="h-full flex flex-col">
      <PageHeader
        title="公共数据"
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
          { key: "key", title: "键", render: (r) => <span className="font-mono">{r.key}</span> },
          { key: "type", title: "类型", render: (r) => TYPE_LABELS[r.type] ?? r.type },
          { key: "value", title: "值", render: (r) => <span className="block max-w-xs truncate font-mono text-text-secondary">{r.value}</span> },
          { key: "isEnabled", title: "启用", render: (r) => (r.isEnabled ? "是" : "否") },
        ]}
        rows={items}
        loading={loading}
        emptyText="暂无公共数据"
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
        title={(editing ? "编辑" : "新建") + "公共数据"}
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
          <Field label="类型">
            <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              {TYPES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </Select>
          </Field>
          <Field label="键"><TextInput className="font-mono" value={form.key || ""} onChange={(e) => setForm({ ...form, key: e.target.value })} /></Field>
          <Field label="值"><TextArea rows={4} value={form.value || ""} onChange={(e) => setForm({ ...form, value: e.target.value })} /></Field>
          <Checkbox label="启用" checked={!!form.isEnabled} onChange={(e) => setForm({ ...form, isEnabled: e.target.checked })} />
        </div>
      </Modal>
    </div>
  );
}
