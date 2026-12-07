import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, Search } from "lucide-react";
import { autotestService } from "@/api/services";
import type { UiElement, UiPage, LocatorType } from "@/types/autotest";
import Modal from "@/components/ui/Modal";
import DataTable, { TextAction, Tag, type Column } from "@/components/ui/DataTable";
import Popconfirm from "@/components/ui/Popconfirm";
import { Field, TextInput, TextArea, Select, Button, Switch } from "@/components/ui/Form";
import { toast } from "@/components/ui/Toast";

/** AutoTest 元素定位类型（9 种） */
export const LOCATOR_TYPES: { value: LocatorType; label: string }[] = [
  { value: "xpath", label: "XPath" },
  { value: "css", label: "CSS" },
  { value: "text", label: "文本" },
  { value: "role", label: "Role" },
  { value: "label", label: "Label" },
  { value: "placeholder", label: "Placeholder" },
  { value: "test_id", label: "Test ID" },
  { value: "id", label: "ID" },
  { value: "name", label: "Name" },
];

interface ElementForm {
  name: string;
  locatorType: LocatorType;
  locatorValue: string;
  locatorIndex: number;
  backup1Type: LocatorType | "";
  backup1Value: string;
  backup1Index: number;
  backup2Type: LocatorType | "";
  backup2Value: string;
  backup2Index: number;
  waitTime: number;
  isIframe: boolean;
  iframeLocator: string;
  description: string;
}

const emptyForm = (pageId: string): ElementForm => ({
  name: "", locatorType: "xpath", locatorValue: "", locatorIndex: 0,
  backup1Type: "", backup1Value: "", backup1Index: 0,
  backup2Type: "", backup2Value: "", backup2Index: 0,
  waitTime: 0, isIframe: false, iframeLocator: "", description: "",
});

interface ElementDrawerProps {
  open: boolean;
  page: UiPage | null;
  projectId: string;
  onClose: () => void;
}

/**
 * 元素管理抽屉（AutoTest 模式）：
 * 表格支持多选 → 批量删除（跳过被步骤引用的）；表单用分隔线区分 主定位/备用1/备用2/配置
 */
export default function ElementDrawer({ open, page, projectId, onClose }: ElementDrawerProps) {
  const [items, setItems] = useState<UiElement[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchKey, setSearchKey] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<UiElement | null>(null);
  const [form, setForm] = useState<ElementForm>(emptyForm(""));
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!open || !page) return;
    setLoading(true);
    const res = await autotestService.uiElements.list({ projectId, pageId: page.id });
    if (res.ok) setItems(res.data.items);
    else toast.error(res.error || "加载元素失败");
    setLoading(false);
  }, [open, page?.id, projectId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (!open) { setSelectedIds([]); setShowForm(false); } }, [open]);

  const filtered = searchKey.trim()
    ? items.filter((i) => i.name.toLowerCase().includes(searchKey.trim().toLowerCase()))
    : items;

  const openNew = () => {
    setEditing(null);
    setForm(emptyForm(page?.id || ""));
    setShowForm(true);
  };
  const openEdit = (row: UiElement) => {
    setEditing(row);
    setForm({
      name: row.name,
      locatorType: (row.locatorType || "xpath") as LocatorType,
      locatorValue: row.locatorValue || "",
      locatorIndex: Number(row.locatorIndex) || 0,
      backup1Type: (row.backup1Type || "") as LocatorType | "",
      backup1Value: row.backup1Value || "",
      backup1Index: Number(row.backup1Index) || 0,
      backup2Type: (row.backup2Type || "") as LocatorType | "",
      backup2Value: row.backup2Value || "",
      backup2Index: Number(row.backup2Index) || 0,
      waitTime: Number(row.waitTime) || 0,
      isIframe: !!row.isIframe,
      iframeLocator: row.iframeLocator || "",
      description: row.description || "",
    });
    setShowForm(true);
  };
  const save = async () => {
    if (!form.name.trim()) { toast.warning("请输入元素名称"); return; }
    if (!form.locatorValue.trim()) { toast.warning("请输入定位表达式"); return; }
    setSaving(true);
    try {
      const payload = {
        projectId, pageId: page?.id || "",
        name: form.name,
        locatorType: form.locatorType, locatorValue: form.locatorValue, locatorIndex: Number(form.locatorIndex) || 0,
        backup1Type: form.backup1Type, backup1Value: form.backup1Value, backup1Index: Number(form.backup1Index) || 0,
        backup2Type: form.backup2Type, backup2Value: form.backup2Value, backup2Index: Number(form.backup2Index) || 0,
        waitTime: Number(form.waitTime) || 0,
        isIframe: form.isIframe ? 1 : 0,
        iframeLocator: form.iframeLocator, description: form.description,
      } as any;
      const res = editing
        ? await autotestService.uiElements.update(editing.id, payload, projectId)
        : await autotestService.uiElements.create(payload);
      if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      toast.success(editing ? "更新成功" : "创建成功");
      setShowForm(false);
      void load();
    } finally {
      setSaving(false);
    }
  };
  const del = async (row: UiElement) => {
    const res = await autotestService.uiElements.remove(row.id, projectId);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("删除成功");
    void load();
  };
  const batchDelete = async () => {
    if (!selectedIds.length) return;
    const res = await autotestService.batchDeleteUiElements(projectId, selectedIds);
    if (!res.ok) { toast.error(res.error || "批量删除失败"); return; }
    const skipped = res.data?.skipped || 0;
    toast.success(`删除成功（${res.data?.deleted ?? 0} 个）${skipped ? `，跳过 ${skipped} 个被引用的元素` : ""}`);
    setSelectedIds([]);
    void load();
  };
  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const columns: Column<UiElement>[] = [
    {
      key: "select", title: "", width: "36px",
      render: (r) => (
        <input
          type="checkbox"
          checked={selectedIds.includes(r.id)}
          onClick={(e) => e.stopPropagation()}
          onChange={() => toggleSelect(r.id)}
          className="accent-accent"
          aria-label={`选择元素 ${r.name}`}
        />
      ),
    },
    { key: "name", title: "名称", render: (r) => <span title={r.name} className="block max-w-28 truncate">{r.name}</span> },
    { key: "locatorType", title: "定位类型", render: (r) => <Tag color="blue">{r.locatorType}</Tag> },
    {
      key: "locatorValue", title: "定位表达式",
      render: (r) => <span title={r.locatorValue} className="block max-w-52 truncate font-mono text-text-secondary">{r.locatorValue}</span>,
    },
    { key: "waitTime", title: "等待(秒)", align: "center" },
    { key: "isIframe", title: "iframe", align: "center", render: (r) => <Tag color={r.isIframe ? "orange" : "gray"}>{r.isIframe ? "是" : "否"}</Tag> },
  ];

  const LocatorFields = ({ prefix, label, required }: { prefix: "" | "backup1" | "backup2"; label: string; required?: boolean }) => {
    const typeKey = prefix === "" ? "locatorType" : `${prefix}Type`;
    const valueKey = prefix === "" ? "locatorValue" : `${prefix}Value`;
    const indexKey = prefix === "" ? "locatorIndex" : `${prefix}Index`;
    return (
      <div className="mb-4">
        <div className="flex items-center gap-2 mb-2">
          <span className="h-px flex-1 bg-border/60" />
          <span className="text-[11px] font-medium text-text-tertiary">{label}</span>
          <span className="h-px flex-1 bg-border/60" />
        </div>
        <div className="grid grid-cols-[120px_1fr_80px] gap-2">
          <Field label="定位类型" required={required}>
            <Select value={(form as any)[typeKey] || ""} onChange={(e) => setForm({ ...form, [typeKey]: e.target.value })}>
              {!required && <option value="">（不设置）</option>}
              {LOCATOR_TYPES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </Select>
          </Field>
          <Field label="定位表达式" required={required}>
            <TextArea value={(form as any)[valueKey] || ""} onChange={(e) => setForm({ ...form, [valueKey]: e.target.value })} rows={1} className="font-mono" />
          </Field>
          <Field label="下标">
            <TextInput type="number" value={(form as any)[indexKey] ?? 0} onChange={(e) => setForm({ ...form, [indexKey]: Number(e.target.value) })} />
          </Field>
        </div>
      </div>
    );
  };

  return (
    <>
      <div className={`fixed inset-0 z-40 ${open ? "pointer-events-auto" : "pointer-events-none"}`}>
        <div
          onClick={onClose}
          className={`absolute inset-0 bg-slate-950/50 transition-opacity ${open ? "opacity-100" : "opacity-0"}`}
        />
        <div
          className={`absolute right-0 top-0 h-full w-[800px] max-w-[92vw] bg-bg-card shadow-2xl flex flex-col transition-transform duration-200 ${
            open ? "translate-x-0" : "translate-x-full"
          }`}
          role="dialog"
          aria-modal="true"
          aria-label={`元素管理 - ${page?.name || ""}`}
        >
          <div className="flex items-center justify-between px-4 py-3 border-b border-border/60 shrink-0">
            <h3 className="text-sm font-semibold">元素管理 - {page?.name || ""}</h3>
            <button onClick={onClose} className="rounded p-1 text-text-tertiary hover:bg-bg-elevated hover:text-text" aria-label="关闭">✕</button>
          </div>
          <div className="flex-1 min-h-0 flex flex-col p-4">
            <div className="flex items-center justify-between mb-3 shrink-0">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-tertiary" />
                <TextInput value={searchKey} onChange={(e) => setSearchKey(e.target.value)} placeholder="搜索元素名称" className="!w-52 !pl-8" />
              </div>
              <div className="flex items-center gap-2">
                <Popconfirm
                  title={`确定删除选中的 ${selectedIds.length} 个元素？被页面步骤引用的元素将被跳过。`}
                  okText="删除"
                  onConfirm={() => void batchDelete()}
                >
                  <Button variant="danger" disabled={!selectedIds.length} className="!py-1.5 !px-2.5">
                    <Trash2 className="w-3.5 h-3.5" /> 批量删除{selectedIds.length ? `（${selectedIds.length}）` : ""}
                  </Button>
                </Popconfirm>
                <Button onClick={openNew} className="!py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 新增元素</Button>
              </div>
            </div>
            <DataTable
              columns={columns}
              rows={filtered}
              loading={loading}
              rowActions={(row) => (
                <>
                  <TextAction icon={<Pencil className="w-3.5 h-3.5" />} label="编辑" onClick={() => openEdit(row)} />
                  <Popconfirm title="确定删除该元素？若被页面步骤引用则无法删除，请先删除相关步骤。" okText="删除" onConfirm={() => void del(row)}>
                    <TextAction icon={<Trash2 className="w-3.5 h-3.5" />} label="删除" danger onClick={() => {}} />
                  </Popconfirm>
                </>
              )}
              emptyText="暂无元素，点击「新增元素」开始"
            />
          </div>
        </div>
      </div>

      <Modal
        open={showForm}
        title={`${editing ? "编辑" : "新增"}元素`}
        onClose={() => setShowForm(false)}
        width="max-w-[600px]"
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowForm(false)}>取消</Button>
            <Button onClick={() => void save()} loading={saving}>保存</Button>
          </>
        }
      >
        <Field label="元素名称" required>
          <TextInput value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="请输入元素名称" />
        </Field>
        <div className="mt-3">
          <LocatorFields prefix="" label="主定位" required />
          <LocatorFields prefix="backup1" label="备用定位 1（可选）" />
          <LocatorFields prefix="backup2" label="备用定位 2（可选）" />
          <div className="mb-4">
            <div className="flex items-center gap-2 mb-2">
              <span className="h-px flex-1 bg-border/60" />
              <span className="text-[11px] font-medium text-text-tertiary">配置</span>
              <span className="h-px flex-1 bg-border/60" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="等待时间（秒）">
                <TextInput type="number" value={form.waitTime} onChange={(e) => setForm({ ...form, waitTime: Number(e.target.value) })} />
              </Field>
              <Field label="在 iframe 中">
                <div className="pt-1.5">
                  <Switch checked={form.isIframe} onChange={(v) => setForm({ ...form, isIframe: v })} />
                </div>
              </Field>
            </div>
            {form.isIframe && (
              <div className="mt-3">
                <Field label="iframe 定位表达式">
                  <TextArea value={form.iframeLocator} onChange={(e) => setForm({ ...form, iframeLocator: e.target.value })} rows={1} className="font-mono" />
                </Field>
              </div>
            )}
            <Field label="描述">
              <TextArea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={2} />
            </Field>
          </div>
        </div>
      </Modal>
    </>
  );
}
