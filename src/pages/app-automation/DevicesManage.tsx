import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw, Smartphone, MonitorSmartphone } from "lucide-react";
import { autotestService } from "@/api/services";
import { confirmAction } from "@/components/ConfirmDialog";
import { toast } from "@/components/ui/Toast";
import Modal from "@/components/ui/Modal";
import DataTable, { Tag, TextAction, type Column } from "@/components/ui/DataTable";
import { Field, TextInput, Select, Button, PageHeader } from "@/components/ui/Form";
import type { AppDevice } from "@/types/autotest";

interface FormState {
  name: string; udid: string; platform: string; deviceName: string; osVersion: string;
  deviceType: string; screenWidth: string; screenHeight: string;
  appiumPort: string; appiumServer: string; remark: string;
}

const emptyForm = (): FormState => ({
  name: "", udid: "", platform: "Android", deviceName: "", osVersion: "",
  deviceType: "emulator", screenWidth: "", screenHeight: "",
  appiumPort: "4723", appiumServer: "", remark: "",
});

/** APP 自动化 — 设备管理（真机 / 模拟器，Appium 通过 udid 定位） */
export default function DevicesManage({ projectId }: { projectId: string }) {
  const [items, setItems] = useState<AppDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AppDevice | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    const res = await autotestService.appAutomation.devices.list(projectId);
    if (res.ok) setItems(res.data.items || []);
    else toast.error(res.error || "加载设备失败");
    setLoading(false);
  }, [projectId]);

  useEffect(() => { void load(); }, [load]);

  const openNew = () => { setEditing(null); setForm(emptyForm()); setErrors({}); setFormOpen(true); };
  const openEdit = (row: AppDevice) => {
    setEditing(row);
    setForm({
      name: row.name || "", udid: row.udid || "", platform: row.platform || "Android",
      deviceName: row.deviceName || "", osVersion: row.osVersion || "",
      deviceType: row.deviceType || "emulator",
      screenWidth: String(row.screenWidth || ""), screenHeight: String(row.screenHeight || ""),
      appiumPort: String(row.appiumPort || 4723), appiumServer: row.appiumServer || "",
      remark: row.remark || "",
    });
    setErrors({});
    setFormOpen(true);
  };

  const save = async () => {
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = "请输入设备名称";
    if (!form.udid.trim()) errs.udid = "请输入设备 UDID（adb devices 可查看）";
    // FIX-C14: 前端同步校验（后端 POST/PUT 也校验，这里提前提示避免往返）
    const udid = form.udid.trim();
    if (udid) {
      const dup = items.find((d) => String(d.udid).trim() === udid && d.id !== editing?.id);
      if (dup) errs.udid = "该设备 UDID 已登记";
    }
    const appiumServer = form.appiumServer.trim();
    if (appiumServer && !/^https?:\/\//i.test(appiumServer)) {
      errs.appiumServer = "Appium 地址必须以 http(s):// 开头";
    }
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      const payload = {
        projectId, name: form.name.trim(), udid: form.udid.trim(),
        platform: form.platform as AppDevice["platform"],
        deviceName: form.deviceName.trim(), osVersion: form.osVersion.trim(),
        deviceType: form.deviceType as AppDevice["deviceType"],
        screenWidth: Number(form.screenWidth) || 0,
        screenHeight: Number(form.screenHeight) || 0, appiumPort: Number(form.appiumPort) || 4723,
        appiumServer: form.appiumServer.trim(), remark: form.remark.trim(),
      };
      const res = editing
        ? await autotestService.appAutomation.devices.update(editing.id, payload, projectId)
        : await autotestService.appAutomation.devices.create(payload);
      if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      toast.success(editing ? "设备已更新" : "设备已添加");
      setFormOpen(false);
      void load();
    } finally { setSaving(false); }
  };

  const remove = async (row: AppDevice) => {
    if (!await confirmAction({ title: "删除设备？", message: `将移除设备「${row.name}」。`, confirmLabel: "确认删除" })) return;
    const res = await autotestService.appAutomation.devices.remove(row.id, projectId);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("设备已删除");
    void load();
  };

  const columns: Column<AppDevice>[] = [
    {
      key: "name", title: "设备名称",
      render: (r) => (
        <div className="flex items-center gap-2 min-w-0">
          {r.deviceType === "real" ? <Smartphone className="w-3.5 h-3.5 text-accent shrink-0" /> : <MonitorSmartphone className="w-3.5 h-3.5 text-text-tertiary shrink-0" />}
          <div className="min-w-0">
            <div className="truncate font-medium">{r.name}</div>
            <div className="text-[10px] text-text-tertiary font-mono truncate">{r.udid}</div>
          </div>
        </div>
      ),
    },
    { key: "platform", title: "平台", align: "center", render: (r) => <Tag color="blue">{r.platform}</Tag> },
    { key: "deviceType", title: "类型", align: "center", render: (r) => <Tag color={r.deviceType === "real" ? "green" : "gray"}>{r.deviceType === "real" ? "真机" : "模拟器"}</Tag> },
    {
      key: "osVersion", title: "系统版本", align: "center",
      render: (r) => <span className="text-xs">{r.osVersion || "—"}</span>,
    },
    {
      key: "appiumServer", title: "Appium 服务", align: "center",
      render: (r) => (
        <span className="text-[11px] font-mono text-text-tertiary">
          {r.appiumServer || `127.0.0.1:${r.appiumPort || 4723}`}
        </span>
      ),
    },
    {
      key: "isOnline", title: "状态", align: "center",
      render: (r) => <Tag color={r.isOnline ? "green" : "gray"}>{r.isOnline ? "在线" : "离线"}</Tag>,
    },
  ];

  return (
    <div className="h-full flex flex-col">
      <PageHeader
        title="设备管理"
        count={items.length}
        actions={
          <>
            <Button variant="secondary" onClick={() => void load()} className="!py-1.5 !px-2.5" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></Button>
            <Button onClick={openNew} className="!py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 添加设备</Button>
          </>
        }
      />

      <DataTable
        columns={columns}
        rows={items}
        loading={loading}
        emptyText="暂无设备"
        emptyHint="点击「添加设备」登记真机或模拟器"
        rowActions={(row) => (
          <>
            <TextAction icon={<Pencil className="w-3.5 h-3.5" />} label="编辑" onClick={() => openEdit(row)} />
            <TextAction icon={<Trash2 className="w-3.5 h-3.5" />} label="删除" danger onClick={() => void remove(row)} />
          </>
        )}
      />

      <Modal
        open={formOpen}
        title={editing ? "编辑设备" : "添加设备"}
        onClose={() => setFormOpen(false)}
        width="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)}>取消</Button>
            <Button onClick={() => void save()} loading={saving}>保存</Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="设备名称" required error={errors.name}>
              <TextInput value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="如：Pixel 7 模拟器" />
            </Field>
            <Field label="设备 UDID" required error={errors.udid} hint="adb devices 输出中的 device id">
              <TextInput value={form.udid} onChange={(e) => setForm({ ...form, udid: e.target.value })} placeholder="emulator-5554" className="font-mono" />
            </Field>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Field label="平台">
              <Select value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })}>
                <option value="Android">Android</option>
                <option value="iOS">iOS</option>
              </Select>
            </Field>
            <Field label="设备类型">
              <Select value={form.deviceType} onChange={(e) => setForm({ ...form, deviceType: e.target.value })}>
                <option value="emulator">模拟器</option>
                <option value="real">真机</option>
              </Select>
            </Field>
            <Field label="系统版本">
              <TextInput value={form.osVersion} onChange={(e) => setForm({ ...form, osVersion: e.target.value })} placeholder="如 13" />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Appium 服务地址" error={errors.appiumServer} hint="留空则用 127.0.0.1 + 端口；填写时必须带 http(s)://">
              <TextInput value={form.appiumServer} onChange={(e) => setForm({ ...form, appiumServer: e.target.value })} placeholder="http://127.0.0.1:4723" className="font-mono" />
            </Field>
            <Field label="Appium 端口">
              <TextInput type="number" value={form.appiumPort} onChange={(e) => setForm({ ...form, appiumPort: e.target.value })} />
            </Field>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Field label="设备型号">
              <TextInput value={form.deviceName} onChange={(e) => setForm({ ...form, deviceName: e.target.value })} placeholder="Pixel 7" />
            </Field>
            <Field label="屏幕宽">
              <TextInput type="number" value={form.screenWidth} onChange={(e) => setForm({ ...form, screenWidth: e.target.value })} placeholder="1080" />
            </Field>
            <Field label="屏幕高">
              <TextInput type="number" value={form.screenHeight} onChange={(e) => setForm({ ...form, screenHeight: e.target.value })} placeholder="2400" />
            </Field>
          </div>
          <Field label="备注">
            <TextInput value={form.remark} onChange={(e) => setForm({ ...form, remark: e.target.value })} placeholder="选填" />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
