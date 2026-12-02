import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw } from "lucide-react";
import { wharttestService } from "@/api/services";
import type { UiElement, UiPage, LocatorType } from "@/types/wharttest";
import { confirmAction } from "@/components/ConfirmDialog";
import Modal from "@/components/ui/Modal";
import DataTable from "@/components/ui/DataTable";
import { toast } from "@/components/ui/Toast";
import { Field, TextInput, TextArea, Select, Checkbox, Button, PageHeader } from "@/components/ui/Form";

export const LOCATOR_TYPES: { value: LocatorType; label: string }[] = [
  { value: "css", label: "CSS" },
  { value: "xpath", label: "XPath" },
  { value: "text", label: "文本" },
  { value: "role", label: "ARIA Role" },
  { value: "label", label: "Label" },
  { value: "placeholder", label: "Placeholder" },
  { value: "test_id", label: "Test ID" },
  { value: "id", label: "ID" },
  { value: "name", label: "Name 属性" },
];

/** 元素管理 — 主定位 + 2 备用定位 + 等待/iframe */
export default function ElementsManage({ projectId }: { projectId: string }) {
  const [items, setItems] = useState<UiElement[]>([]);
  const [pages, setPages] = useState<UiPage[]>([]);
  const [pageFilter, setPageFilter] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<UiElement | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});

  const loadPages = async () => {
    const res = await wharttestService.uiPages.list({ projectId });
    if (res.ok) setPages(res.data?.items || []);
  };
  const load = useCallback(async () => {
    setLoading(true);
    const res = await wharttestService.uiElements.list({ projectId, pageId: pageFilter || undefined });
    if (res.ok) setItems(res.data?.items || []);
    else toast.error(res.error || "加载失败");
    setLoading(false);
  }, [projectId, pageFilter]);

  useEffect(() => { void loadPages(); }, [projectId]);
  useEffect(() => { void load(); }, [load]);

  const emptyForm = (pageId: string) => ({
    pageId, name: "",
    locatorType: "css", locatorValue: "", locatorIndex: 0,
    backup1Type: "", backup1Value: "", backup1Index: 0,
    backup2Type: "", backup2Value: "", backup2Index: 0,
    waitTime: 0, isIframe: false, iframeLocator: "", description: "",
  });

  const openNew = () => { setEditing(null); setForm(emptyForm(pageFilter)); setShowForm(true); };
  const openEdit = (row: UiElement) => {
    setEditing(row);
    setForm({
      pageId: row.pageId || "", name: row.name,
      locatorType: row.locatorType || "css", locatorValue: row.locatorValue || "", locatorIndex: Number(row.locatorIndex) || 0,
      backup1Type: row.backup1Type || "", backup1Value: row.backup1Value || "", backup1Index: Number(row.backup1Index) || 0,
      backup2Type: row.backup2Type || "", backup2Value: row.backup2Value || "", backup2Index: Number(row.backup2Index) || 0,
      waitTime: Number(row.waitTime) || 0, isIframe: !!row.isIframe, iframeLocator: row.iframeLocator || "", description: row.description || "",
    });
    setShowForm(true);
  };
  const save = async () => {
    setSaving(true);
    try {
      // isIframe 用 0/1 写入（SQLite INTEGER，避免布尔绑定问题）
      const payload = {
        projectId, pageId: form.pageId || "", name: form.name,
        locatorType: form.locatorType, locatorValue: form.locatorValue, locatorIndex: Number(form.locatorIndex) || 0,
        backup1Type: form.backup1Type || "", backup1Value: form.backup1Value || "", backup1Index: Number(form.backup1Index) || 0,
        backup2Type: form.backup2Type || "", backup2Value: form.backup2Value || "", backup2Index: Number(form.backup2Index) || 0,
        waitTime: Number(form.waitTime) || 0, isIframe: form.isIframe ? 1 : 0, iframeLocator: form.iframeLocator || "", description: form.description || "",
      } as any; // isIframe 以 0/1 写入 SQLite INTEGER 列
      const res = editing ? await wharttestService.uiElements.update(editing.id, payload) : await wharttestService.uiElements.create(payload);
      if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      toast.success(editing ? "已更新" : "已创建"); setShowForm(false); void load();
    } finally {
      setSaving(false);
    }
  };
  const del = async (row: UiElement) => {
    if (!await confirmAction({ title: "删除元素？", message: `即将删除“${row.name}”。`, confirmLabel: "确认删除" })) return;
    const res = await wharttestService.uiElements.remove(row.id);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("已删除"); void load();
  };

  const pageName = (id: string) => pages.find((p) => p.id === id)?.name || "—";
  const locLabel = (t: string, v: string) => (v ? `${t}:${v}` : "—");

  return (
    <div className="h-full flex flex-col">
      <PageHeader
        title="元素管理"
        count={items.length}
        actions={
          <>
            <Select value={pageFilter} onChange={(e) => setPageFilter(e.target.value)} className="!py-1.5 !px-2">
              <option value="">全部页面</option>
              {pages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
            <Button variant="secondary" onClick={() => void load()} className="!py-1.5 !px-2.5" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></Button>
            <Button onClick={openNew} className="!py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 新建元素</Button>
          </>
        }
      />
      <DataTable
        columns={[
          { key: "name", title: "名称" },
          { key: "page", title: "页面", render: (r) => pageName(r.pageId) },
          { key: "locator", title: "主定位", render: (r) => <span className="block max-w-[10rem] truncate font-mono text-text-secondary">{locLabel(r.locatorType, r.locatorValue)}</span> },
          { key: "backup1", title: "备用1", render: (r) => <span className="block max-w-[8rem] truncate font-mono text-text-tertiary">{locLabel(r.backup1Type, r.backup1Value)}</span> },
          { key: "backup2", title: "备用2", render: (r) => <span className="block max-w-[8rem] truncate font-mono text-text-tertiary">{locLabel(r.backup2Type, r.backup2Value)}</span> },
          { key: "waitTime", title: "等待" },
          { key: "isIframe", title: "iframe", render: (r) => (r.isIframe ? "是" : "否") },
        ]}
        rows={items}
        loading={loading}
        emptyText="暂无元素"
        emptyHint="点击右上角「新建元素」开始"
        rowActions={(r) => (
          <>
            <button onClick={() => openEdit(r)} className="p-1 text-text-tertiary hover:text-accent" title="编辑"><Pencil className="w-3.5 h-3.5" /></button>
            <button onClick={() => void del(r)} className="p-1 text-text-tertiary hover:text-danger" title="删除"><Trash2 className="w-3.5 h-3.5" /></button>
          </>
        )}
      />

      <Modal
        open={showForm}
        title={(editing ? "编辑" : "新建") + "元素"}
        onClose={() => setShowForm(false)}
        width="max-w-2xl"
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
            <Field label="所属页面">
              <Select value={form.pageId || ""} onChange={(e) => setForm({ ...form, pageId: e.target.value })}>
                <option value="">（无）</option>
                {pages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </Field>
          </div>

          {([["主定位", "locatorType", "locatorValue", "locatorIndex"], ["备用定位 1", "backup1Type", "backup1Value", "backup1Index"], ["备用定位 2", "backup2Type", "backup2Value", "backup2Index"]] as const).map(([label, tKey, vKey, iKey]) => (
            <fieldset key={tKey} className="border border-border/50 rounded-lg p-3">
              <legend className="text-xs text-text-secondary px-1">{label}</legend>
              <div className="grid grid-cols-[10rem_1fr_5rem] gap-2">
                <Select value={form[tKey] || ""} onChange={(e) => setForm({ ...form, [tKey]: e.target.value })}>
                  <option value="">（类型）</option>
                  {LOCATOR_TYPES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </Select>
                <TextInput className="font-mono" value={form[vKey] || ""} onChange={(e) => setForm({ ...form, [vKey]: e.target.value })} placeholder="定位值" />
                <TextInput type="number" value={form[iKey] ?? 0} onChange={(e) => setForm({ ...form, [iKey]: Number(e.target.value) })} placeholder="序号" title="定位序号（>0 时启用）" />
              </div>
            </fieldset>
          ))}

          <div className="grid grid-cols-3 gap-3">
            <Field label="等待时间(s)"><TextInput type="number" value={form.waitTime ?? 0} onChange={(e) => setForm({ ...form, waitTime: Number(e.target.value) })} /></Field>
            <div className="flex items-end pb-2">
              <Checkbox label="在 iframe 内" checked={!!form.isIframe} onChange={(e) => setForm({ ...form, isIframe: e.target.checked })} />
            </div>
            <Field label="iframe 定位"><TextInput className="font-mono" value={form.iframeLocator || ""} onChange={(e) => setForm({ ...form, iframeLocator: e.target.value })} /></Field>
          </div>
          <Field label="描述"><TextArea rows={2} value={form.description || ""} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
        </div>
      </Modal>
    </div>
  );
}
