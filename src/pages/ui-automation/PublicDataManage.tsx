import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw, Info } from "lucide-react";
import { autotestService } from "@/api/services";
import type { UiPublicData } from "@/types/autotest";
import Modal from "@/components/ui/Modal";
import DataTable, { TextAction, Tag } from "@/components/ui/DataTable";
import Popconfirm from "@/components/ui/Popconfirm";
import { toast } from "@/components/ui/Toast";
import { Field, TextInput, TextArea, Select, Checkbox, Button, PageHeader } from "@/components/ui/Form";

const TYPE_LABELS: Record<number, string> = { 0: "文本", 1: "数字", 2: "JSON", 3: "其他" };

const TYPES = [
  { value: "0", label: "文本" },
  { value: "1", label: "数字" },
  { value: "2", label: "JSON" },
  { value: "3", label: "其他" },
];

/** 公共数据管理 — 可被用例引用的全局键值（AutoTest 模式） */
export default function PublicDataManage({ projectId }: { projectId: string }) {
  const [items, setItems] = useState<UiPublicData[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<UiPublicData | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    const res = await autotestService.uiPublicData.list({ projectId });
    if (res.ok) setItems(res.data?.items || []);
    else toast.error(res.error || "加载失败");
    setLoading(false);
  }, [projectId]);

  useEffect(() => { void load(); }, [load]);

  const openNew = () => { setEditing(null); setErrors({}); setForm({ type: "0", key: "", value: "", isEnabled: true }); setShowForm(true); };
  const openEdit = (row: UiPublicData) => {
    setEditing(row);
    setErrors({});
    setForm({ type: String(row.type ?? 0), key: row.key, value: row.value, isEnabled: !!row.isEnabled });
    setShowForm(true);
  };
  const save = async () => {
    if (!String(form.key || "").trim()) { setErrors({ key: "请输入键名" }); return; }
    setErrors({});
    setSaving(true);
    try {
      const payload = { projectId, type: Number(form.type), key: form.key, value: form.value, isEnabled: !!form.isEnabled } as any;
      const res = editing ? await autotestService.uiPublicData.update(editing.id, payload, projectId) : await autotestService.uiPublicData.create(payload);
      if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      toast.success(editing ? "已更新" : "已创建"); setShowForm(false); void load();
    } finally {
      setSaving(false);
    }
  };
  const del = async (row: UiPublicData) => {
    const res = await autotestService.uiPublicData.remove(row.id, projectId);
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
      {/* FIX-C17: 死功能提示——公共数据当前不被执行器消费，避免用户误以为配置已生效 */}
      <div className="mb-2 flex shrink-0 items-center gap-2 rounded-lg border border-accent/30 bg-accent/5 px-3 py-2 text-xs text-text-secondary">
        <Info className="h-3.5 w-3.5 shrink-0 text-accent" />
        <span>当前版本该数据暂未被执行器消费，仅作预留</span>
      </div>
      <DataTable
        columns={[
          { key: "key", title: "键", render: (r) => <Tag color="blue">{r.key}</Tag> },
          { key: "type", title: "类型", render: (r) => <Tag color="gray">{TYPE_LABELS[r.type] ?? r.type}</Tag> },
          { key: "value", title: "值", render: (r) => r.value
            ? <span title={r.value} className="block max-w-xs truncate font-mono text-accent">{r.value}</span>
            : <span className="text-text-tertiary">-</span> },
          { key: "isEnabled", title: "启用", render: (r) => <Tag color={r.isEnabled ? "green" : "gray"}>{r.isEnabled ? "启用" : "停用"}</Tag> },
        ]}
        rows={items}
        loading={loading}
        emptyText="暂无公共数据"
        emptyHint="点击右上角「新建」开始"
        pagination
        rowActions={(r) => (
          <>
            <TextAction icon={<Pencil className="w-3 h-3" />} label="编辑" onClick={() => openEdit(r)} />
            <Popconfirm title={`确定删除该公共数据「${r.key}」？`} onConfirm={() => void del(r)}>
              <TextAction icon={<Trash2 className="w-3 h-3" />} label="删除" danger onClick={() => {}} />
            </Popconfirm>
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
          <Field label="键" required error={errors.key}><TextInput className="font-mono" value={form.key || ""} onChange={(e) => setForm({ ...form, key: e.target.value })} /></Field>
          <Field label="值"><TextArea rows={4} value={form.value || ""} onChange={(e) => setForm({ ...form, value: e.target.value })} /></Field>
          <Checkbox label="启用" checked={!!form.isEnabled} onChange={(e) => setForm({ ...form, isEnabled: e.target.checked })} />
        </div>
      </Modal>
    </div>
  );
}