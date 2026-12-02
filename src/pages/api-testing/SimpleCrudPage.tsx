import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw } from "lucide-react";
import { confirmAction } from "@/components/ConfirmDialog";
import Modal from "@/components/ui/Modal";
import DataTable, { type Column } from "@/components/ui/DataTable";
import { PageHeader, Field, TextInput, TextArea, Select, Checkbox, Button } from "@/components/ui/Form";
import { toast } from "@/components/ui/Toast";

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
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await list({ projectId });
    if (res.ok) setItems(res.data?.items || []);
    else toast.error(res.error || "加载失败");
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
    setSaving(true);
    try {
      const payload = { ...form, projectId };
      const res = editing ? await update(editing.id, payload) : await create(payload);
      if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      toast.success(editing ? "已更新" : "已创建");
      setShowForm(false);
      void load();
    } finally {
      setSaving(false);
    }
  };
  const del = async (row: T) => {
    if (!await confirmAction({ title: `删除${title}？`, message: `即将删除“${(row as any).name || row.id}”。`, confirmLabel: "确认删除" })) return;
    const res = await remove(row.id);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("已删除");
    void load();
  };

  const tableColumns: Column<T>[] = columns.map((c) => ({
    key: c.key,
    title: c.label,
    render: c.render ? (row: T) => c.render!(row) : undefined,
  }));

  const renderField = (f: CrudField) => {
    if (f.type === "textarea") {
      return (
        <Field key={f.key} label={f.label}>
          <TextArea value={form[f.key] ?? ""} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} placeholder={f.placeholder} rows={5} />
        </Field>
      );
    }
    if (f.type === "checkbox") {
      return (
        <div key={f.key}>
          <Checkbox label={f.label} checked={!!form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.checked })} />
        </div>
      );
    }
    if (f.type === "select") {
      return (
        <Field key={f.key} label={f.label}>
          <Select value={form[f.key] ?? ""} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}>
            {(f.options || []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        </Field>
      );
    }
    return (
      <Field key={f.key} label={f.label}>
        <TextInput
          type={f.type === "number" ? "number" : "text"}
          value={form[f.key] ?? ""}
          onChange={(e) => setForm({ ...form, [f.key]: f.type === "number" ? Number(e.target.value) : e.target.value })}
          placeholder={f.placeholder}
        />
      </Field>
    );
  };

  return (
    <div className="h-full flex flex-col">
      <PageHeader
        title={title}
        count={items.length}
        actions={
          <>
            <Button variant="secondary" onClick={() => void load()} title="刷新" className="!py-1.5 !px-2.5"><RefreshCw className="w-3.5 h-3.5" /></Button>
            <Button onClick={openNew} className="!py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 新建</Button>
          </>
        }
      />
      <DataTable
        columns={tableColumns}
        rows={items}
        loading={loading}
        emptyText={emptyHint || "暂无数据"}
        rowActions={(row) => (
          <>
            <button onClick={() => openEdit(row)} className="p-1 text-text-tertiary hover:text-accent" title="编辑"><Pencil className="w-3.5 h-3.5" /></button>
            <button onClick={() => void del(row)} className="p-1 text-text-tertiary hover:text-danger" title="删除"><Trash2 className="w-3.5 h-3.5" /></button>
          </>
        )}
      />

      <Modal
        open={showForm}
        title={`${editing ? "编辑" : "新建"}${title}`}
        onClose={() => setShowForm(false)}
        width="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowForm(false)}>取消</Button>
            <Button onClick={() => void save()} loading={saving}>保存</Button>
          </>
        }
      >
        <div className="space-y-3">{fields.map(renderField)}</div>
      </Modal>
    </div>
  );
}
