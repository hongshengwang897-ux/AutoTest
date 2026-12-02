import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw, ExternalLink } from "lucide-react";
import { wharttestService } from "@/api/services";
import type { UiElement, UiPage } from "@/types/wharttest";
import DataTable, { TextAction, Tag, type Column } from "@/components/ui/DataTable";
import Popconfirm from "@/components/ui/Popconfirm";
import { Field, TextInput, TextArea, Select, Button, Switch } from "@/components/ui/Form";
import { toast } from "@/components/ui/Toast";
import ElementDrawer from "@/components/ui/ElementDrawer";

/**
 * 元素管理（WHartTest 模式）：
 * 主表列出「页面」（页面下含元素），点击行右侧「元素」按钮打开元素抽屉。
 */
export default function ElementsManage({ projectId }: { projectId: string }) {
  const [pages, setPages] = useState<UiPage[]>([]);
  const [items, setItems] = useState<UiElement[]>([]);
  const [pageFilter, setPageFilter] = useState("");
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<UiElement | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);
  const [drawerPage, setDrawerPage] = useState<UiPage | null>(null);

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

  const openNew = () => {
    setEditing(null);
    setForm({
      pageId: pageFilter, name: "",
      locatorType: "xpath", locatorValue: "", locatorIndex: 0,
      backup1Type: "", backup1Value: "", backup1Index: 0,
      backup2Type: "", backup2Value: "", backup2Index: 0,
      waitTime: 0, isIframe: false, iframeLocator: "", description: "",
    });
    setShowForm(true);
  };
  const openEdit = (row: UiElement) => {
    setEditing(row);
    setForm({
      pageId: row.pageId || "", name: row.name,
      locatorType: row.locatorType || "xpath", locatorValue: row.locatorValue || "", locatorIndex: Number(row.locatorIndex) || 0,
      backup1Type: row.backup1Type || "", backup1Value: row.backup1Value || "", backup1Index: Number(row.backup1Index) || 0,
      backup2Type: row.backup2Type || "", backup2Value: row.backup2Value || "", backup2Index: Number(row.backup2Index) || 0,
      waitTime: Number(row.waitTime) || 0, isIframe: !!row.isIframe, iframeLocator: row.iframeLocator || "", description: row.description || "",
    });
    setShowForm(true);
  };
  const save = async () => {
    if (!form.name?.trim()) { toast.warning("请输入元素名称"); return; }
    if (!form.locatorValue?.trim()) { toast.warning("请输入定位表达式"); return; }
    setSaving(true);
    try {
      const payload = {
        projectId, pageId: form.pageId || "", name: form.name,
        locatorType: form.locatorType, locatorValue: form.locatorValue, locatorIndex: Number(form.locatorIndex) || 0,
        backup1Type: form.backup1Type, backup1Value: form.backup1Value, backup1Index: Number(form.backup1Index) || 0,
        backup2Type: form.backup2Type, backup2Value: form.backup2Value, backup2Index: Number(form.backup2Index) || 0,
        waitTime: Number(form.waitTime) || 0, isIframe: form.isIframe ? 1 : 0,
        iframeLocator: form.iframeLocator, description: form.description,
      } as any;
      const res = editing ? await wharttestService.uiElements.update(editing.id, payload) : await wharttestService.uiElements.create(payload);
      if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      toast.success(editing ? "已更新" : "已创建");
      setShowForm(false);
      void load();
    } finally {
      setSaving(false);
    }
  };
  const del = async (row: UiElement) => {
    const res = await wharttestService.uiElements.remove(row.id);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("已删除");
    void load();
  };

  const pageName = (id: string) => pages.find((p) => p.id === id)?.name || "—";

  const columns: Column<UiElement>[] = [
    { key: "name", title: "名称", render: (r) => <span title={r.name} className="block max-w-32 truncate">{r.name}</span> },
    { key: "pageId", title: "页面", render: (r) => <Tag color="blue">{pageName(r.pageId)}</Tag> },
    {
      key: "locatorValue", title: "主定位",
      render: (r) => {
        const val = r.locatorValue ? `${r.locatorType}:${r.locatorValue}` : "—";
        return <span title={val} className="block max-w-52 truncate font-mono text-text-secondary">{val}</span>;
      },
    },
    {
      key: "backup1Value", title: "备用1",
      render: (r) => (r.backup1Value
        ? <span title={`${r.backup1Type}:${r.backup1Value}`} className="block max-w-40 truncate font-mono text-text-tertiary">{r.backup1Type}:{r.backup1Value}</span>
        : <span className="text-text-tertiary">-</span>),
    },
    {
      key: "backup2Value", title: "备用2",
      render: (r) => (r.backup2Value
        ? <span title={`${r.backup2Type}:${r.backup2Value}`} className="block max-w-40 truncate font-mono text-text-tertiary">{r.backup2Type}:{r.backup2Value}</span>
        : <span className="text-text-tertiary">-</span>),
    },
    { key: "waitTime", title: "等待", align: "center" },
    { key: "isIframe", title: "iframe", align: "center", render: (r) => <Tag color={r.isIframe ? "orange" : "gray"}>{r.isIframe ? "是" : "否"}</Tag> },
  ];

  return (
    <div className="h-full flex flex-col">
      <div className="flex items-center justify-between mb-3 shrink-0">
        <h2 className="text-sm font-semibold">元素管理 <span className="text-[10px] text-text-tertiary font-normal">({items.length})</span></h2>
        <div className="flex items-center gap-2">
          <Select value={pageFilter} onChange={(e) => setPageFilter(e.target.value)} className="!w-[180px]" aria-label="页面筛选">
            <option value="">全部页面</option>
            {pages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          <Button variant="secondary" onClick={() => void load()} title="刷新" className="!py-1.5 !px-2.5"><RefreshCw className="w-3.5 h-3.5" /></Button>
          <Button onClick={openNew} className="!py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 新建元素</Button>
        </div>
      </div>

      <DataTable
        columns={columns}
        rows={items}
        loading={loading}
        rowActions={(row) => {
          const page = pages.find((p) => p.id === row.pageId);
          return (
            <>
              {page && (
                <TextAction
                  icon={<ExternalLink className="w-3.5 h-3.5" />}
                  label="元素"
                  onClick={() => setDrawerPage(page)}
                  title={`查看页面「${page.name}」下的元素`}
                />
              )}
              <TextAction icon={<Pencil className="w-3.5 h-3.5" />} label="编辑" onClick={() => openEdit(row)} />
              <Popconfirm title="确定删除该元素？若被页面步骤引用则无法删除，请先删除相关步骤。" okText="删除" onConfirm={() => void del(row)}>
                <TextAction icon={<Trash2 className="w-3.5 h-3.5" />} label="删除" danger onClick={() => {}} />
              </Popconfirm>
            </>
          );
        }}
        emptyText="暂无元素，点击「新建元素」开始"
      />

      <ElementDrawer
        open={!!drawerPage}
        page={drawerPage}
        projectId={projectId}
        onClose={() => setDrawerPage(null)}
      />

      {/* 快速新建（不打开抽屉时的简化表单） */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setShowForm(false)}>
          <div className="w-full max-w-xl rounded-xl border border-border bg-bg-card shadow-2xl flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="px-5 py-3.5 border-b border-border/60 font-semibold text-sm">{editing ? "编辑" : "新建"}元素</div>
            <div className="p-5 space-y-3 overflow-auto">
              <Field label="名称" required><TextInput value={form.name || ""} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="所属页面">
                  <Select value={form.pageId || ""} onChange={(e) => setForm({ ...form, pageId: e.target.value })}>
                    <option value="">（无）</option>
                    {pages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </Select>
                </Field>
                <Field label="定位类型">
                  <Select value={form.locatorType || "xpath"} onChange={(e) => setForm({ ...form, locatorType: e.target.value })}>
                    {["xpath", "css", "text", "role", "label", "placeholder", "test_id", "id", "name"].map((t) => <option key={t}>{t}</option>)}
                  </Select>
                </Field>
              </div>
              <Field label="定位表达式" required><TextInput value={form.locatorValue || ""} onChange={(e) => setForm({ ...form, locatorValue: e.target.value })} className="font-mono" /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="等待时间（秒）"><TextInput type="number" value={form.waitTime ?? 0} onChange={(e) => setForm({ ...form, waitTime: Number(e.target.value) })} /></Field>
                <Field label="在 iframe 中">
                  <div className="pt-1.5"><Switch checked={!!form.isIframe} onChange={(v) => setForm({ ...form, isIframe: v })} /></div>
                </Field>
              </div>
              {form.isIframe && (
                <Field label="iframe 定位表达式"><TextInput value={form.iframeLocator || ""} onChange={(e) => setForm({ ...form, iframeLocator: e.target.value })} className="font-mono" /></Field>
              )}
              <Field label="描述"><TextArea value={form.description || ""} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={2} /></Field>
            </div>
            <div className="px-5 py-3.5 border-t border-border/60 flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setShowForm(false)}>取消</Button>
              <Button onClick={() => void save()} loading={saving}>保存</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
