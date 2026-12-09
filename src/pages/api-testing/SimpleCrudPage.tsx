import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw } from "lucide-react";
import Modal from "@/components/ui/Modal";
import DataTable, { TextAction, type Column } from "@/components/ui/DataTable";
import Popconfirm from "@/components/ui/Popconfirm";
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
  list: (params: { projectId: string } & Record<string, string | undefined>) => Promise<{ ok: boolean; data?: { items: T[] }; error?: string }>;
  create: (data: any) => Promise<{ ok: boolean; error?: string }>;
  update: (id: string, data: any, projectId: string) => Promise<{ ok: boolean; error?: string }>;
  remove: (id: string, projectId: string) => Promise<{ ok: boolean; error?: string }>;
  projectId: string;
  emptyHint?: string;
  /** 附加列表过滤参数（如 environmentId）——变化时重新加载，实现按维度隔离显示 */
  listParams?: Record<string, string | undefined>;
  /** 新建表单的默认值（如当前选中的 environmentId） */
  formDefaults?: Record<string, any>;
  /** 页签栏右侧的额外操作区（如导入按钮/环境选择器） */
  toolbar?: React.ReactNode;
}

/** 通用 CRUD 表格页面：4 个管理页共用，减少重复代码 */
export default function SimpleCrudPage<T extends { id: string }>({
  title, columns, fields, list, create, update, remove, projectId, emptyHint, listParams, formDefaults, toolbar,
}: SimpleCrudPageProps<T>) {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<T | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await list({ projectId, ...(listParams || {}) });
    if (res.ok) setItems(res.data?.items || []);
    else toast.error(res.error || "加载失败");
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, projectId, JSON.stringify(listParams || {})]);

  useEffect(() => { void load(); }, [load]);

  const openNew = () => {
    setEditing(null);
    setForm({ ...Object.fromEntries(fields.map((f) => [f.key, f.type === "checkbox" ? false : ""])), ...(formDefaults || {}) });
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
      // FIX-B8 数值字段空串按未填处理为 undefined；undefined 字段不提交（后端 compact 忽略 undefined，
      // 更新时保持原值、新建时用默认值），避免 Number("")=0 覆盖原值
      for (const f of fields) {
        if (f.type === "number" && (payload[f.key] === "" || payload[f.key] === undefined)) payload[f.key] = undefined;
      }
      for (const k of Object.keys(payload)) {
        if (payload[k] === undefined) delete payload[k];
      }
      const res = editing ? await update(editing.id, payload, projectId) : await create(payload);
      if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      toast.success(editing ? "已更新" : "已创建");
      setShowForm(false);
      void load();
    } finally {
      setSaving(false);
    }
  };
  const del = async (row: T) => {
    const res = await remove(row.id, projectId);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("已删除");
    void load();
  };

  const tableColumns: Column<T>[] = columns.map((c) => ({
    key: c.key,
    title: c.label,
    render: c.render ? (row: T) => c.render!(row) : undefined,
  }));

  /** FIX-B8 数值输入解析：空串/非法值返回 undefined（不再被 Number("") 隐式转成 0） */
  const parseNumberInput = (raw: string): number | undefined => {
    if (raw === "") return undefined;
    const n = Number(raw);
    return Number.isNaN(n) ? undefined : n;
  };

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
          onChange={(e) => setForm({ ...form, [f.key]: f.type === "number" ? parseNumberInput(e.target.value) : e.target.value })}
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
            {toolbar}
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
        pagination
        rowActions={(row) => (
          <>
            <TextAction icon={<Pencil className="w-3.5 h-3.5" />} label="编辑" onClick={() => openEdit(row)} />
            <Popconfirm title={`删除该${title}？`} okText="删除" onConfirm={() => void del(row)}>
              <TextAction icon={<Trash2 className="w-3.5 h-3.5" />} label="删除" danger onClick={() => {}} />
            </Popconfirm>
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
