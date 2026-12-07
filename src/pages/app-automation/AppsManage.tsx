import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw, Package } from "lucide-react";
import { autotestService } from "@/api/services";
import { confirmAction } from "@/components/ConfirmDialog";
import { toast } from "@/components/ui/Toast";
import Modal from "@/components/ui/Modal";
import DataTable, { Tag, TextAction, type Column } from "@/components/ui/DataTable";
import { Field, TextInput, Select, Button, PageHeader } from "@/components/ui/Form";
import type { AppInfo } from "@/types/autotest";

interface FormState {
  name: string; packageName: string; platform: string; version: string;
  appPath: string; activityName: string; remark: string;
}

const emptyForm = (): FormState => ({
  name: "", packageName: "", platform: "Android", version: "",
  appPath: "", activityName: "", remark: "",
});

/** APP 自动化 — 应用管理（被测 APK / IPA） */
export default function AppsManage({ projectId }: { projectId: string }) {
  const [items, setItems] = useState<AppInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AppInfo | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    const res = await autotestService.appAutomation.apps.list(projectId);
    if (res.ok) setItems(res.data.items || []);
    else toast.error(res.error || "加载应用失败");
    setLoading(false);
  }, [projectId]);

  useEffect(() => { void load(); }, [load]);

  const openNew = () => { setEditing(null); setForm(emptyForm()); setErrors({}); setFormOpen(true); };
  const openEdit = (row: AppInfo) => {
    setEditing(row);
    setForm({
      name: row.name || "", packageName: row.packageName || "", platform: row.platform || "Android",
      version: row.version || "", appPath: row.appPath || "", activityName: row.activityName || "",
      remark: row.remark || "",
    });
    setErrors({});
    setFormOpen(true);
  };

  const save = async () => {
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = "请输入应用名称";
    if (!form.packageName.trim()) errs.packageName = "请输入包名（Android 如 com.xxx.app）";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      const payload = {
        projectId, name: form.name.trim(), packageName: form.packageName.trim(),
        platform: form.platform as AppInfo["platform"],
        version: form.version.trim(), appPath: form.appPath.trim(),
        activityName: form.activityName.trim(), remark: form.remark.trim(),
      };
      const res = editing
        ? await autotestService.appAutomation.apps.update(editing.id, payload, projectId)
        : await autotestService.appAutomation.apps.create(payload);
      if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      toast.success(editing ? "应用已更新" : "应用已添加");
      setFormOpen(false);
      void load();
    } finally { setSaving(false); }
  };

  const remove = async (row: AppInfo) => {
    if (!await confirmAction({ title: "删除应用？", message: `将移除应用「${row.name}」。`, confirmLabel: "确认删除" })) return;
    const res = await autotestService.appAutomation.apps.remove(row.id, projectId);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("应用已删除");
    void load();
  };

  const columns: Column<AppInfo>[] = [
    {
      key: "name", title: "应用名称",
      render: (r) => (
        <div className="flex items-center gap-2 min-w-0">
          <Package className="w-3.5 h-3.5 text-accent shrink-0" />
          <div className="min-w-0">
            <div className="truncate font-medium">{r.name}</div>
            <div className="text-[10px] text-text-tertiary font-mono truncate">{r.packageName}</div>
          </div>
        </div>
      ),
    },
    { key: "platform", title: "平台", align: "center", render: (r) => <Tag color="blue">{r.platform}</Tag> },
    { key: "version", title: "版本", align: "center", render: (r) => <span className="text-xs">{r.version || "—"}</span> },
    {
      key: "activityName", title: "启动 Activity",
      render: (r) => <span className="text-[11px] font-mono text-text-tertiary truncate">{r.activityName || "—"}</span>,
    },
    {
      key: "isActive", title: "状态", align: "center",
      render: (r) => <Tag color={r.isActive ? "green" : "gray"}>{r.isActive ? "启用" : "停用"}</Tag>,
    },
  ];

  return (
    <div className="h-full flex flex-col">
      <PageHeader
        title="应用管理"
        count={items.length}
        actions={
          <>
            <Button variant="secondary" onClick={() => void load()} className="!py-1.5 !px-2.5" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></Button>
            <Button onClick={openNew} className="!py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 添加应用</Button>
          </>
        }
      />

      <DataTable
        columns={columns}
        rows={items}
        loading={loading}
        emptyText="暂无应用"
        emptyHint="点击「添加应用」登记被测 APK / IPA"
        rowActions={(row) => (
          <>
            <TextAction icon={<Pencil className="w-3.5 h-3.5" />} label="编辑" onClick={() => openEdit(row)} />
            <TextAction icon={<Trash2 className="w-3.5 h-3.5" />} label="删除" danger onClick={() => void remove(row)} />
          </>
        )}
      />

      <Modal
        open={formOpen}
        title={editing ? "编辑应用" : "添加应用"}
        onClose={() => setFormOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)}>取消</Button>
            <Button onClick={() => void save()} loading={saving}>保存</Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="应用名称" required error={errors.name}>
              <TextInput value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="如：商城 App" />
            </Field>
            <Field label="包名" required error={errors.packageName}>
              <TextInput value={form.packageName} onChange={(e) => setForm({ ...form, packageName: e.target.value })} placeholder="com.example.shop" className="font-mono" />
            </Field>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Field label="平台">
              <Select value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })}>
                <option value="Android">Android</option>
                <option value="iOS">iOS</option>
              </Select>
            </Field>
            <Field label="版本号">
              <TextInput value={form.version} onChange={(e) => setForm({ ...form, version: e.target.value })} placeholder="1.0.0" />
            </Field>
            <Field label="启动 Activity" hint="Android 必填">
              <TextInput value={form.activityName} onChange={(e) => setForm({ ...form, activityName: e.target.value })} placeholder=".MainActivity" className="font-mono" />
            </Field>
          </div>
          <Field label="安装包路径" hint="可选，用于安装 APK">
            <TextInput value={form.appPath} onChange={(e) => setForm({ ...form, appPath: e.target.value })} placeholder="/path/to/app.apk" className="font-mono" />
          </Field>
          <Field label="备注">
            <TextInput value={form.remark} onChange={(e) => setForm({ ...form, remark: e.target.value })} placeholder="选填" />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
