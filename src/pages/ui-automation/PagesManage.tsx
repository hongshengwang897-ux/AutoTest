import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw } from "lucide-react";
import { wharttestService } from "@/api/services";
import type { UiPage, UiModule } from "@/types/wharttest";
import Modal from "@/components/ui/Modal";
import DataTable, { TextAction, Tag } from "@/components/ui/DataTable";
import Popconfirm from "@/components/ui/Popconfirm";
import { toast } from "@/components/ui/Toast";
import { Field, TextInput, TextArea, Select, Button } from "@/components/ui/Form";

/** 页面管理 — 被测页面的 URL 与归属模块（WHartTest PageList 模式） */
export default function PagesManage({ projectId, defaultModuleId }: { projectId: string; defaultModuleId?: string }) {
  const [items, setItems] = useState<UiPage[]>([]);
  const [modules, setModules] = useState<UiModule[]>([]);
  const [moduleFilter, setModuleFilter] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<UiPage | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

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
    setErrors({});
    setForm({ name: "", url: "", description: "", moduleId: moduleFilter || defaultModuleId || "" });
    setShowForm(true);
  };
  const openEdit = (row: UiPage) => {
    setEditing(row);
    setErrors({});
    setForm({ name: row.name, url: row.url, description: row.description || "", moduleId: row.moduleId || "" });
    setShowForm(true);
  };
  const save = async () => {
    const errs: Record<string, string> = {};
    if (!String(form.name || "").trim()) errs.name = "请输入页面名称";
    if (!String(form.url || "").trim()) errs.url = "请输入页面 URL";
    setErrors(errs);
    if (Object.keys(errs).length) return;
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
    const res = await wharttestService.uiPages.remove(row.id);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("已删除"); void load();
  };

  // 客户端搜索（名称/URL），与 DataTable pagination 配合
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((i) => (i.name || "").toLowerCase().includes(q) || (i.url || "").toLowerCase().includes(q));
  }, [items, search]);

  const moduleName = (id: string) => modules.find((m) => m.id === id)?.name || "-";

  return (
    <div className="h-full flex flex-col">
      {/* 页头：左侧筛选 + 搜索，右侧操作按钮 */}
      <div className="flex items-center justify-between mb-4 shrink-0">
        <div className="flex items-center gap-2">
          <Select value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)} className="w-[180px] !py-1.5 !px-2" aria-label="模块筛选">
            <option value="">全部模块</option>
            {modules.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </Select>
          <TextInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder="搜索页面名称/URL" className="w-[260px]" />
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => void load()} className="!py-1.5 !px-2.5" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></Button>
          <Button onClick={openNew} className="!py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 新增页面</Button>
        </div>
      </div>
      <DataTable
        columns={[
          { key: "name", title: "页面名称", render: (r) => r.name || "-" },
          { key: "module", title: "模块", render: (r) => <Tag color="blue">{moduleName(r.moduleId)}</Tag> },
          { key: "url", title: "URL", render: (r) => r.url
            ? <span title={r.url} className="block max-w-[16rem] truncate text-accent">{r.url}</span>
            : <span className="text-text-tertiary">-</span> },
          { key: "description", title: "描述", render: (r) => <span className="block max-w-xs truncate">{r.description || "-"}</span> },
        ]}
        rows={filtered}
        loading={loading}
        emptyText="暂无页面"
        emptyHint="点击右上角「新增页面」开始"
        pagination
        rowActions={(r) => (
          <>
            <TextAction icon={<Pencil className="w-3 h-3" />} label="编辑" onClick={() => openEdit(r)} />
            <Popconfirm title={`确定删除该页面「${r.name}」？若页面下存在步骤或元素被步骤引用，将无法删除。`} onConfirm={() => void del(r)}>
              <TextAction icon={<Trash2 className="w-3 h-3" />} label="删除" danger onClick={() => {}} />
            </Popconfirm>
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
          <Field label="名称" required error={errors.name}><TextInput value={form.name || ""} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="页面名称" /></Field>
          <Field label="URL" required error={errors.url}><TextInput className="font-mono" value={form.url || ""} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://..." /></Field>
          <Field label="所属模块" hint="新建时自动带入左侧选中模块">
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