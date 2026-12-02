import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw } from "lucide-react";
import { wharttestService } from "@/api/services";
import type { UiElement, UiPage, LocatorType } from "@/types/wharttest";
import Modal from "@/components/ui/Modal";
import DataTable, { TextAction, Tag } from "@/components/ui/DataTable";
import Popconfirm from "@/components/ui/Popconfirm";
import { toast } from "@/components/ui/Toast";
import { Field, TextInput, TextArea, Select, Checkbox, Button } from "@/components/ui/Form";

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

/** 元素管理 — 主定位 + 2 备用定位 + 等待/iframe（WHartTest 模式） */
export default function ElementsManage({ projectId }: { projectId: string }) {
  const [items, setItems] = useState<UiElement[]>([]);
  const [pages, setPages] = useState<UiPage[]>([]);
  const [pageFilter, setPageFilter] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<UiElement | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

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

  const openNew = () => { setEditing(null); setErrors({}); setForm(emptyForm(pageFilter)); setShowForm(true); };
  const openEdit = (row: UiElement) => {
    setEditing(row);
    setErrors({});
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
    const errs: Record<string, string> = {};
    if (!String(form.name || "").trim()) errs.name = "请输入元素名称";
    if (!String(form.locatorValue || "").trim()) errs.locatorValue = "请输入主定位值";
    setErrors(errs);
    if (Object.keys(errs).length) return;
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
    const res = await wharttestService.uiElements.remove(row.id);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("已删除"); void load();
  };

  // 客户端搜索（名称）
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((i) => (i.name || "").toLowerCase().includes(q));
  }, [items, search]);

  const pageName = (id: string) => pages.find((p) => p.id === id)?.name || "-";
  const locLabel = (t: string, v: string) => (v ? `${t}:${v}` : "-");

  return (
    <div className="h-full flex flex-col">
      {/* 页头：左侧页面筛选 + 搜索，右侧新建元素 */}
      <div className="flex items-center justify-between mb-4 shrink-0">
        <div className="flex items-center gap-2">
          <Select value={pageFilter} onChange={(e) => setPageFilter(e.target.value)} className="w-[180px] !py-1.5 !px-2" aria-label="页面筛选">
            <option value="">全部页面</option>
            {pages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          <TextInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder="搜索元素名称" className="w-[260px]" />
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => void load()} className="!py-1.5 !px-2.5" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></Button>
          <Button onClick={openNew} className="!py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 新建元素</Button>
        </div>
      </div>
      <DataTable
        columns={[
          { key: "name", title: "名称", render: (r) => r.name || "-" },
          { key: "page", title: "页面", render: (r) => <Tag color="blue">{pageName(r.pageId)}</Tag> },
          { key: "locator", title: "主定位", render: (r) => r.locatorValue
            ? <span title={locLabel(r.locatorType, r.locatorValue)} className="block max-w-[10rem] truncate font-mono text-accent">{locLabel(r.locatorType, r.locatorValue)}</span>
            : <span className="text-text-tertiary">-</span> },
          { key: "backup1", title: "备用1", render: (r) => r.backup1Value
            ? <span title={locLabel(r.backup1Type, r.backup1Value)} className="block max-w-[8rem] truncate font-mono text-text-secondary">{locLabel(r.backup1Type, r.backup1Value)}</span>
            : <span className="text-text-tertiary">-</span> },
          { key: "backup2", title: "备用2", render: (r) => r.backup2Value
            ? <span title={locLabel(r.backup2Type, r.backup2Value)} className="block max-w-[8rem] truncate font-mono text-text-secondary">{locLabel(r.backup2Type, r.backup2Value)}</span>
            : <span className="text-text-tertiary">-</span> },
          { key: "waitTime", title: "等待", render: (r) => Number(r.waitTime) || 0 },
          { key: "isIframe", title: "iframe", render: (r) => <Tag color="gray">{r.isIframe ? "是" : "否"}</Tag> },
        ]}
        rows={filtered}
        loading={loading}
        emptyText="暂无元素"
        emptyHint="点击右上角「新建元素」开始"
        pagination
        rowActions={(r) => (
          <>
            <TextAction icon={<Pencil className="w-3 h-3" />} label="编辑" onClick={() => openEdit(r)} />
            <Popconfirm title={`确定删除该元素「${r.name}」？`} onConfirm={() => void del(r)}>
              <TextAction icon={<Trash2 className="w-3 h-3" />} label="删除" danger onClick={() => {}} />
            </Popconfirm>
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
            <Field label="名称" required error={errors.name}><TextInput value={form.name || ""} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="所属页面">
              <Select value={form.pageId || ""} onChange={(e) => setForm({ ...form, pageId: e.target.value })}>
                <option value="">（无）</option>
                {pages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </Field>
          </div>

          {([["主定位", "locatorType", "locatorValue", "locatorIndex", true], ["备用定位 1", "backup1Type", "backup1Value", "backup1Index", false], ["备用定位 2", "backup2Type", "backup2Value", "backup2Index", false]] as const).map(([label, tKey, vKey, iKey, req]) => (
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
              {req && errors.locatorValue ? <div className="mt-1 text-[11px] text-danger">{errors.locatorValue}</div> : null}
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