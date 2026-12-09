import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw, HeartPulse, Info } from "lucide-react";
import { autotestService } from "@/api/services";
import type { Actuator } from "@/types/autotest";
import Modal from "@/components/ui/Modal";
import DataTable, { TextAction, Tag } from "@/components/ui/DataTable";
import Popconfirm from "@/components/ui/Popconfirm";
import { toast } from "@/components/ui/Toast";
import { Field, TextInput, TextArea, Select, Checkbox, Button, PageHeader } from "@/components/ui/Form";

/** 执行器管理 — 注册/心跳/能力/并发槽位（AutoTest 模式） */
export default function ActuatorsManage({ projectId }: { projectId: string }) {
  const [items, setItems] = useState<Actuator[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<Actuator | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});

  const load = useCallback(async () => {
    setLoading(true);
    const res = await autotestService.uiActuators.list({ projectId });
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
    if (!String(form.name || "").trim()) { toast.warning("请输入执行器名称"); return; }
    setSaving(true);
    try {
      const payload = {
        projectId, name: form.name, defaultBrowser: form.defaultBrowser,
        supportedBrowsers: JSON.parse(form.supportedBrowsers || "[]"),
        supportsHeaded: !!form.supportsHeaded, supportsHeadless: !!form.supportsHeadless,
        maxSlots: Number(form.maxSlots) || 0, isOpen: !!form.isOpen,
        labels: JSON.parse(form.labels || "[]"), os: form.os, version: form.version,
      };
      const res = editing ? await autotestService.uiActuators.update(editing.id, payload, projectId) : await autotestService.uiActuators.create(payload);
      if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      toast.success(editing ? "已更新" : "已创建"); setShowForm(false); void load();
    } catch { toast.error("JSON 字段格式错误，请检查"); } finally { setSaving(false); }
  };
  const del = async (row: Actuator) => {
    const res = await autotestService.uiActuators.remove(row.id, projectId);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("已删除"); void load();
  };
  const heartbeat = async (row: Actuator) => {
    const res = await autotestService.actuatorHeartbeat(row.id, { busySlots: Number(row.busySlots) || 0 });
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
            <Button onClick={openNew} className="!py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 注册执行器</Button>
          </>
        }
      />
      {/* FIX-C17: 死功能提示——执行器注册/心跳当前不被调度消费，避免用户误以为配置已生效 */}
      <div className="mb-2 flex shrink-0 items-center gap-2 rounded-lg border border-accent/30 bg-accent/5 px-3 py-2 text-xs text-text-secondary">
        <Info className="h-3.5 w-3.5 shrink-0 text-accent" />
        <span>当前版本该数据暂未被执行器消费，仅作预留</span>
      </div>
      <DataTable
        columns={[
          { key: "name", title: "名称", render: (r) => r.name || "-" },
          { key: "browsers", title: "浏览器", render: (r) => <Tag color="blue">{Array.isArray(r.supportedBrowsers) && r.supportedBrowsers.length ? r.supportedBrowsers.join(", ") : "-"}</Tag> },
          { key: "defaultBrowser", title: "默认浏览器", render: (r) => <span className="font-mono text-text-secondary">{r.defaultBrowser || "-"}</span> },
          { key: "slots", title: "槽位", render: (r) => {
            const max = Number(r.maxSlots) || 0, busy = Number(r.busySlots) || 0, avail = Math.max(0, max - busy);
            return <span className="inline-flex items-center gap-1.5"><span className="font-mono text-text-secondary">{busy}/{max}</span><Tag color="green">{avail} 可用</Tag></span>;
          } },
          { key: "os", title: "系统", render: (r) => r.os || "-" },
          { key: "lastHeartbeat", title: "心跳时间", render: (r) => <span className="text-text-secondary" title={r.lastHeartbeat || ""}>{relativeTime(r.lastHeartbeat)}</span> },
          { key: "status", title: "状态", render: (r) => <Tag color={isOnline(r.lastHeartbeat) ? "green" : "gray"}>{isOnline(r.lastHeartbeat) ? "在线" : "离线"}</Tag> },
        ]}
        rows={items}
        loading={loading}
        emptyText="暂无执行器"
        emptyHint="点击右上角「注册执行器」开始"
        pagination
        rowActions={(r) => (
          <>
            <TextAction icon={<HeartPulse className="w-3 h-3" />} label="心跳" onClick={() => void heartbeat(r)} />
            <TextAction icon={<Pencil className="w-3 h-3" />} label="编辑" onClick={() => openEdit(r)} />
            <Popconfirm title={`确定删除该执行器「${r.name}」？`} onConfirm={() => void del(r)}>
              <TextAction icon={<Trash2 className="w-3 h-3" />} label="删除" danger onClick={() => {}} />
            </Popconfirm>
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
            <Field label="名称" required><TextInput value={form.name || ""} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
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

/** 相对时间（如「3 分钟前」） */
function relativeTime(iso?: string): string {
  if (!iso) return "—";
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return iso;
  const diff = Date.now() - t;
  const m = Math.floor(diff / 60000);
  if (m < 1) return "刚刚";
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时前`;
  return `${Math.floor(h / 24)} 天前`;
}

/** lastHeartbeat 5 分钟内视为在线 */
function isOnline(iso?: string): boolean {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return false;
  return Date.now() - t < 5 * 60000;
}

function safeStr(v: unknown): string {
  if (typeof v === "string") return v;
  try { return JSON.stringify(v ?? [], null, 2); } catch { return "[]"; }
}