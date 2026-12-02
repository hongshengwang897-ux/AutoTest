import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw, HeartPulse } from "lucide-react";
import { wharttestService } from "@/api/services";
import type { Actuator } from "@/types/wharttest";
import { confirmAction } from "@/components/ConfirmDialog";
import Modal from "@/components/ui/Modal";
import DataTable from "@/components/ui/DataTable";
import { toast } from "@/components/ui/Toast";
import { Field, TextInput, TextArea, Select, Checkbox, Button, PageHeader } from "@/components/ui/Form";

/** 执行器管理 — 注册/心跳/能力/并发槽位 */
export default function ActuatorsManage({ projectId }: { projectId: string }) {
  const [items, setItems] = useState<Actuator[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<Actuator | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});

  const load = useCallback(async () => {
    setLoading(true);
    const res = await wharttestService.uiActuators.list({ projectId });
    if (res.ok) setItems(res.data?.items || []);
    else toast.error(res.error || "加载失败");
    setLoading(false);
  }, [projectId]);

  useEffect(() => { void load(); }, [load]);

  const openNew = () => {
    setEditing(null);
    setForm({ name: "", defaultBrowser: "chromium", supportedBrowsers: '["chromium"]', supportsHeaded: true, supportsHeadless: true, maxSlots: 1, isOpen: true, labels: "[]", os: "", version: "" });
    setShowForm(true);
  };
  const openEdit = (row: Actuator) => {
    setEditing(row);
    setForm({
      name: row.name, defaultBrowser: row.defaultBrowser, supportedBrowsers: safeStr(row.supportedBrowsers),
      supportsHeaded: !!row.supportsHeaded, supportsHeadless: !!row.supportsHeadless,
      maxSlots: row.maxSlots, isOpen: !!row.isOpen, labels: safeStr(row.labels), os: row.os || "", version: row.version || "",
    });
    setShowForm(true);
  };
  const save = async () => {
    setSaving(true);
    try {
      const payload = {
        projectId, name: form.name, defaultBrowser: form.defaultBrowser,
        supportedBrowsers: JSON.parse(form.supportedBrowsers || "[]"),
        supportsHeaded: !!form.supportsHeaded, supportsHeadless: !!form.supportsHeadless,
        maxSlots: Number(form.maxSlots) || 0, isOpen: !!form.isOpen,
        labels: JSON.parse(form.labels || "[]"), os: form.os, version: form.version,
      };
      const res = editing ? await wharttestService.uiActuators.update(editing.id, payload) : await wharttestService.uiActuators.create(payload);
      if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      toast.success(editing ? "已更新" : "已创建"); setShowForm(false); void load();
    } catch { toast.error("JSON 字段格式错误，请检查"); } finally { setSaving(false); }
  };
  const del = async (row: Actuator) => {
    if (!await confirmAction({ title: "删除执行器？", message: `即将删除“${row.name}”。`, confirmLabel: "确认删除" })) return;
    const res = await wharttestService.uiActuators.remove(row.id);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("已删除"); void load();
  };
  const heartbeat = async (row: Actuator) => {
    const res = await wharttestService.actuatorHeartbeat(row.id, { busySlots: Number(row.busySlots) || 0 });
    toast[res.ok ? "success" : "error"](res.ok ? "心跳已上报" : res.error || "心跳失败");
    void load();
  };

  return (
    <div className="h-full flex flex-col">
      <PageHeader
        title="执行器"
        count={items.length}
        actions={
          <>
            <Button variant="secondary" onClick={() => void load()} className="!py-1.5 !px-2.5" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></Button>
            <Button onClick={openNew} className="!py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 注册</Button>
          </>
        }
      />
      <DataTable
        columns={[
          { key: "name", title: "名称" },
          { key: "defaultBrowser", title: "默认浏览器", render: (r) => <span className="font-mono">{r.defaultBrowser}</span> },
          { key: "slots", title: "最大/忙时", render: (r) => <span className="font-mono">{Number(r.maxSlots) || 0}/{Number(r.busySlots) || 0}</span> },
          { key: "available", title: "可用", render: (r) => { const available = Math.max(0, (Number(r.maxSlots) || 0) - (Number(r.busySlots) || 0)); return <span className={available > 0 ? "text-accent" : "text-text-tertiary"}>{available}</span>; } },
          { key: "lastHeartbeat", title: "最近心跳", render: (r) => <span className="text-text-secondary">{r.lastHeartbeat || "—"}</span> },
          { key: "os", title: "OS", render: (r) => r.os || "—" },
          { key: "labels", title: "标签", render: (r) => <span className="font-mono text-text-secondary">{Array.isArray(r.labels) ? r.labels.join(", ") : "—"}</span> },
        ]}
        rows={items}
        loading={loading}
        emptyText="暂无执行器"
        emptyHint="点击右上角「注册」开始"
        rowActions={(r) => (
          <>
            <button onClick={() => void heartbeat(r)} className="p-1 text-text-tertiary hover:text-accent" title="心跳"><HeartPulse className="w-3.5 h-3.5" /></button>
            <button onClick={() => openEdit(r)} className="p-1 text-text-tertiary hover:text-accent" title="编辑"><Pencil className="w-3.5 h-3.5" /></button>
            <button onClick={() => void del(r)} className="p-1 text-text-tertiary hover:text-danger" title="删除"><Trash2 className="w-3.5 h-3.5" /></button>
          </>
        )}
      />

      <Modal
        open={showForm}
        title={(editing ? "编辑" : "注册") + "执行器"}
        onClose={() => setShowForm(false)}
        width="max-w-lg"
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
            <Field label="默认浏览器">
              <Select value={form.defaultBrowser || "chromium"} onChange={(e) => setForm({ ...form, defaultBrowser: e.target.value })}>
                {["chromium", "firefox", "webkit"].map((b) => <option key={b} value={b}>{b}</option>)}
              </Select>
            </Field>
          </div>
          <Field label="支持的浏览器（JSON 数组）"><TextArea rows={2} value={form.supportedBrowsers || ""} onChange={(e) => setForm({ ...form, supportedBrowsers: e.target.value })} /></Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="最大并发"><TextInput type="number" value={form.maxSlots ?? 1} onChange={(e) => setForm({ ...form, maxSlots: Number(e.target.value) })} /></Field>
            <Field label="OS"><TextInput value={form.os || ""} onChange={(e) => setForm({ ...form, os: e.target.value })} /></Field>
            <Field label="版本"><TextInput value={form.version || ""} onChange={(e) => setForm({ ...form, version: e.target.value })} /></Field>
          </div>
          <Field label="标签（JSON 数组）"><TextArea rows={2} value={form.labels || ""} onChange={(e) => setForm({ ...form, labels: e.target.value })} placeholder='["linux","gpu"]' /></Field>
          <div className="flex gap-6">
            <Checkbox label="支持有头" checked={!!form.supportsHeaded} onChange={(e) => setForm({ ...form, supportsHeaded: e.target.checked })} />
            <Checkbox label="支持无头" checked={!!form.supportsHeadless} onChange={(e) => setForm({ ...form, supportsHeadless: e.target.checked })} />
            <Checkbox label="开放接单" checked={!!form.isOpen} onChange={(e) => setForm({ ...form, isOpen: e.target.checked })} />
          </div>
        </div>
      </Modal>
    </div>
  );
}

function safeStr(v: unknown): string {
  if (typeof v === "string") return v;
  try { return JSON.stringify(v ?? [], null, 2); } catch { return "[]"; }
}
