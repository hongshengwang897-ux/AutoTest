import { useState, useEffect, useCallback } from "react";
import { Plus, Edit2, Trash2, Webhook, Mail, MessageSquare, TestTube, Check, X, Save } from "lucide-react";
import StatusBadge from "@/components/StatusBadge";
import { confirmAction } from "@/components/ConfirmDialog";
import { alertsService, type AlertItem } from "@/api/services";
import { toast } from "@/components/ui/Toast";

const icons: Record<string, typeof MessageSquare> = { dingtalk: MessageSquare, feishu: MessageSquare, email: Mail, webhook: Webhook };
const labels: Record<string, string> = { dingtalk: "钉钉", feishu: "飞书", email: "邮件", webhook: "通用 Webhook" };

// FIX-D9: 与后端约定的密钥哨兵——GET 返回的 config.secret 为该标记，编辑表单不回显明文哨兵；
// 提交时哨兵不回传（后端保持原值），用户输入新值则按新值提交
const ALERT_MASKED_SENTINEL = "__ALERT_MASKED__";
const MASKED_PLACEHOLDER = "已存储，输入新值以修改";

/** FIX-D9: 保存前前端校验——webhookUrl 非空且 http(s):// 开头（邮件通道校验非空即可）、notifyLevels 至少勾选一项 */
function validateAlertForm(form: AlertItem): string {
  const url = String(form.webhookUrl || "").trim();
  if (!url) return form.channel === "email" ? "接收邮箱不能为空" : "Webhook URL 不能为空";
  if (form.channel !== "email" && !/^https?:\/\//i.test(url)) return "Webhook URL 必须以 http:// 或 https:// 开头";
  if (!form.notifyLevels.length) return "请至少勾选一个通知级别";
  return "";
}

function empty(): AlertItem {
  return { id: "", name: "", channel: "dingtalk", webhookUrl: "", notifyLevels: ["failed"], modules: ["ui"], template: "", testTemplate: "", enabled: true, config: {} };
}

/** 告警操作集合（保存/删除/启停/测试）——独立 hook，让主组件保持精简 */
function useAlertActions(opts: {
  setItems: React.Dispatch<React.SetStateAction<AlertItem[]>>;
  editForm: AlertItem; isNew: boolean; editingId: string | null; cancelEdit: () => void;
}) {
  const { setItems, editForm, isNew, editingId, cancelEdit } = opts;
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const handleSave = async () => {
    if (!editForm.name.trim()) return;
    // FIX-D9: 前端拦截校验（webhookUrl / notifyLevels），失败给明确 toast，不发请求
    const validationError = validateAlertForm(editForm);
    if (validationError) { toast.error(validationError); return; }
    setSaving(true);
    setMessage(null);
    // FIX-D9: 哨兵密钥不回传——剔除 secret 键，后端保持原值
    const payload: AlertItem = { ...editForm };
    if (payload.config?.secret === ALERT_MASKED_SENTINEL) {
      const { secret: _omit, ...restConfig } = payload.config;
      void _omit;
      payload.config = restConfig;
    }
    const res = isNew ? await alertsService.create(payload) : await alertsService.update(editForm.id, payload);
    setSaving(false);
    if (!res.ok) { setMessage({ type: "error", text: res.error || "保存失败" }); return; }
    setItems((prev) => (isNew ? [res.data, ...prev] : prev.map((i) => (i.id === editForm.id ? res.data : i))));
    cancelEdit();
    setMessage({ type: "success", text: "告警通道已保存" });
  };

  const handleDelete = async (id: string) => {
    if (!(await confirmAction({ title: "删除告警通道？", message: "此告警通道会被永久删除。", confirmLabel: "确认删除" }))) return;
    const res = await alertsService.remove(id);
    if (!res.ok) { setMessage({ type: "error", text: res.error || "删除失败" }); return; }
    setItems((prev) => prev.filter((i) => i.id !== id));
    if (editingId === id) cancelEdit();
  };

  const handleToggle = async (item: AlertItem) => {
    const res = await alertsService.update(item.id, { enabled: !item.enabled });
    if (res.ok) setItems((prev) => prev.map((i) => (i.id === item.id ? res.data : i)));
    else setMessage({ type: "error", text: res.error || "状态更新失败" });
  };

  const handleTest = async (id: string) => {
    setTestingId(id);
    setMessage(null);
    const res = await alertsService.test(id);
    setTestingId(null);
    setMessage(res.ok ? { type: "success", text: res.data.message } : { type: "error", text: res.error || "测试消息发送失败" });
  };

  return { saving, testingId, message, handleSave, handleDelete, handleToggle, handleTest };
}

/** 编辑抽屉——渠道基本字段（名称/渠道/URL/加签密钥） */
function AlertChannelFields({ editForm, setEditForm }: { editForm: AlertItem; setEditForm: React.Dispatch<React.SetStateAction<AlertItem>> }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="text-xs text-text-tertiary mb-1 block">名称 *</label>
          <input type="text" value={editForm.name} onChange={e => setEditForm(p => ({ ...p, name: e.target.value }))} className="input w-full" placeholder="QA 团队群" />
        </div>
        <div>
          <label className="text-xs text-text-tertiary mb-1 block">渠道</label>
          <select value={editForm.channel} onChange={e => setEditForm(p => ({ ...p, channel: e.target.value as AlertItem["channel"] }))} className="input w-full">
            <option value="dingtalk">钉钉</option>
            <option value="feishu">飞书</option>
            <option value="email" disabled>邮件（未配置）</option>
            <option value="webhook">通用 Webhook</option>
          </select>
        </div>
      </div>
      <div>
        <label className="text-xs text-text-tertiary mb-1 block">
          {editForm.channel === "email" ? "接收邮箱" : "Webhook URL"}
        </label>
        <input type="text" value={editForm.webhookUrl} onChange={e => setEditForm(p => ({ ...p, webhookUrl: e.target.value }))} className="input font-mono text-xs w-full" placeholder="https://..." />
      </div>
      {editForm.channel === "dingtalk" && (
        <div>
          <label className="text-xs text-text-tertiary mb-1 block">加签密钥（Secret）</label>
          {/* FIX-D9: 哨兵密钥不回显明文，显示占位提示；输入新值则按新值提交 */}
          <input
            type="text"
            value={editForm.config?.secret === ALERT_MASKED_SENTINEL ? "" : editForm.config?.secret || ""}
            onChange={e => setEditForm(p => ({ ...p, config: { ...(p.config || {}), secret: e.target.value } }))}
            className="input font-mono text-xs w-full"
            placeholder={editForm.config?.secret === ALERT_MASKED_SENTINEL ? MASKED_PLACEHOLDER : "SECxxxx（机器人安全设置选「加签」时必填，留空则不加签）"}
          />
        </div>
      )}
    </>
  );
}

/** 编辑抽屉——适用模块/通知级别/消息模板 */
function AlertMetaFields({ editForm, setEditForm }: { editForm: AlertItem; setEditForm: React.Dispatch<React.SetStateAction<AlertItem>> }) {
  return (
    <>
      <div>
        <label className="text-xs text-text-tertiary mb-1 block">适用模块<span className="text-text-tertiary/60 font-normal">（该模块执行完成后才用此通道通知，至少勾一个）</span></label>
        <div className="flex gap-4">
          {[{ v: "ui", l: "UI" }, { v: "api", l: "接口" }, { v: "performance", l: "性能" }].map(({ v, l }) => (
            <label key={v} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={editForm.modules.includes(v)}
                onChange={() => setEditForm((p) => {
                  const has = p.modules.includes(v);
                  const next = has ? p.modules.filter((m) => m !== v) : [...p.modules, v];
                  // 至少保留一个模块，避免通道变成不生效
                  return { ...p, modules: next.length === 0 ? p.modules : next };
                })}
                className="accent-accent"
              />
              {l}
            </label>
          ))}
        </div>
      </div>
      <div>
        <label className="text-xs text-text-tertiary mb-1 block">通知级别</label>
        <div className="flex gap-4">
          {["failed", "timeout", "success", "completed"].map((level) => (
            <label key={level} className="flex items-center gap-2 text-sm" title={level === "completed" ? "无论成败，执行结束即通知（不受全局通知开关限制）" : undefined}>
              <input type="checkbox" checked={editForm.notifyLevels.includes(level)} onChange={(e) => setEditForm((p) => ({ ...p, notifyLevels: e.target.checked ? [...p.notifyLevels, level] : p.notifyLevels.filter((item) => item !== level) }))} className="accent-accent" />
              {level === "failed" ? "失败" : level === "timeout" ? "超时" : level === "completed" ? "执行完毕" : "成功"}
            </label>
          ))}
        </div>
      </div>
      <div>
        <label className="text-xs text-text-tertiary mb-1 block">消息模板<span className="text-text-tertiary/60 font-normal">（执行结果推送用）</span></label>
        <textarea value={editForm.template} onChange={(e) => setEditForm((p) => ({ ...p, template: e.target.value }))} className="input w-full resize-none" rows={3} placeholder="【自动化告警】{{caseName}} 执行失败" />
      </div>
      <div>
        <label className="text-xs text-text-tertiary mb-1 block">测试消息模板<span className="text-text-tertiary/60 font-normal">（仅点「发送测试消息」时用，可用 {'{{name}}/{{channel}}/{{time}}'}）</span></label>
        <textarea value={editForm.testTemplate || ""} onChange={(e) => setEditForm((p) => ({ ...p, testTemplate: e.target.value }))} className="input w-full resize-none" rows={2} placeholder="【AutoTest 测试消息】告警通道「{{name}}」连接成功" />
      </div>
    </>
  );
}

/** 编辑抽屉（新建/编辑通道表单） */
function AlertEditDrawer({ editForm, setEditForm, isNew, saving, cancelEdit, handleSave }: {
  editForm: AlertItem;
  setEditForm: React.Dispatch<React.SetStateAction<AlertItem>>;
  isNew: boolean;
  saving: boolean;
  cancelEdit: () => void;
  handleSave: () => void;
}) {
  return (
    <div className="card p-5 space-y-4 border-accent/40">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">{isNew ? "新建通道" : "编辑通道"}</h3>
        <button onClick={cancelEdit} className="p-1 rounded hover:bg-bg-elevated"><X className="w-4 h-4" /></button>
      </div>
      <AlertChannelFields editForm={editForm} setEditForm={setEditForm} />
      <AlertMetaFields editForm={editForm} setEditForm={setEditForm} />
      <div className="flex items-center justify-end gap-2">
        <button className="btn-secondary" onClick={cancelEdit}>取消</button>
        <button className="btn-primary" onClick={handleSave} disabled={!editForm.name.trim() || saving}>
          <Save className="w-4 h-4" /> {saving ? "保存中..." : "保存"}
        </button>
      </div>
    </div>
  );
}

/** 单个告警通道卡片 */
function AlertCard({ ch, testingId, onEdit, onDelete, onToggle, onTest }: {
  ch: AlertItem; testingId: string | null;
  onEdit: (item: AlertItem) => void; onDelete: (id: string) => void;
  onToggle: (item: AlertItem) => void; onTest: (id: string) => void;
}) {
  const Icon = icons[ch.channel] || Webhook;
  return (
    <div className="card p-5">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-accent/15 flex items-center justify-center">
            <Icon className="w-5 h-5 text-accent" />
          </div>
          <div>
            <h3 className="font-semibold">{ch.name}</h3>
            <div className="text-xs text-text-tertiary">{labels[ch.channel]} · {ch.webhookUrl?.slice(0, 40)}...</div>
            <div className="text-xs text-text-tertiary/80 mt-0.5">适用模块：{(ch.modules && ch.modules.length ? ch.modules : ["ui"]).map((m) => ({ ui: "UI", api: "接口", performance: "性能" }[m] || m)).join("、")}</div>
          </div>
        </div>
        <StatusBadge status={ch.enabled ? "active" : "inactive"} size="sm" />
      </div>

      <div className="flex items-center justify-between pt-4 mt-4 border-t border-border/60">
        <div className="flex items-center gap-3">
          <button
            onClick={() => onToggle(ch)}
            role="switch"
            aria-checked={ch.enabled}
            title={ch.enabled ? "停用告警通道" : "启用告警通道"}
            aria-label={`${ch.enabled ? "停用" : "启用"}告警通道 ${ch.name}`}
            className={`relative w-11 h-6 rounded-full transition-colors shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${ch.enabled ? "bg-accent" : "bg-bg-elevated"}`}
          >
            <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${ch.enabled ? "translate-x-5" : "translate-x-0"}`} />
          </button>
          <span className={`text-xs ${ch.enabled ? "text-success font-medium" : "text-text-tertiary"}`}>{ch.enabled ? "已启用" : "已禁用"}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => onTest(ch.id)}
            title="发送测试消息"
            aria-label={`测试告警通道 ${ch.name}`}
            className="p-1.5 rounded-md hover:bg-accent/15 text-text-secondary hover:text-accent transition-colors"
            disabled={testingId === ch.id}
          >
            {testingId === ch.id ? <Check className="w-4 h-4 text-success" /> : <TestTube className="w-4 h-4" />}
          </button>
          <button title="编辑" aria-label={`编辑告警通道 ${ch.name}`} className="p-1.5 rounded-md hover:bg-bg-elevated text-text-secondary hover:text-text" onClick={() => onEdit(ch)}>
            <Edit2 className="w-4 h-4" />
          </button>
          <button title="删除" aria-label={`删除告警通道 ${ch.name}`} className="p-1.5 rounded-md hover:bg-bg-elevated text-text-secondary hover:text-danger" onClick={() => onDelete(ch.id)}>
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

export default function Alerts() {
  const [items, setItems] = useState<AlertItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<AlertItem>(empty());
  const [isNew, setIsNew] = useState(false);

  const load = useCallback(async () => {
    const res = await alertsService.list();
    if (res.ok) { setItems(res.data.items); setLoadError(null); }
    else setLoadError(res.error || "加载告警通道失败");
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const startEdit = (item?: AlertItem) => {
    if (item) { setEditForm({ ...item }); setIsNew(false); setEditingId(item.id); }
    else { setEditForm(empty()); setIsNew(true); setEditingId("__new__"); }
  };

  const cancelEdit = () => { setEditingId(null); setIsNew(false); };

  const { saving, testingId, message, handleSave, handleDelete, handleToggle, handleTest } = useAlertActions({
    setItems, editForm, isNew, editingId, cancelEdit,
  });

  if (loading) return <div className="flex items-center justify-center h-64 text-text-tertiary">加载中...</div>;

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold mb-1">告警通知</h1>
          <p className="text-sm text-text-tertiary">配置告警通道，测试失败时自动通知</p>
        </div>
        <button className="btn-primary" onClick={() => startEdit()}>
          <Plus className="w-4 h-4" />
          新建通道
        </button>
      </div>

      {message && <div className={`px-4 py-3 rounded-lg border text-sm ${message.type === "success" ? "bg-success/10 border-success/30 text-success" : "bg-danger/10 border-danger/30 text-danger"}`}>{message.text}</div>}

      {/* 首屏加载失败：明确报错 + 重试，不把失败伪装成空列表 */}
      {loadError && (
        <div className="px-4 py-3 rounded-lg border text-sm bg-danger/10 border-danger/30 text-danger flex items-center justify-between gap-3">
          <span>加载失败：{loadError}</span>
          <button className="underline shrink-0" onClick={() => void load()}>重试</button>
        </div>
      )}

      {/* 编辑抽屉 */}
      {editingId && (
        <AlertEditDrawer editForm={editForm} setEditForm={setEditForm} isNew={isNew} saving={saving} cancelEdit={cancelEdit} handleSave={handleSave} />
      )}

      {/* FIX-D9: 空通道列表空状态引导（加载失败时不显示，避免误导师未配置） */}
      {!loadError && items.length === 0 && (
        <div className="rounded-lg border border-dashed border-border/70 px-4 py-12 text-center text-sm text-text-tertiary">
          暂无告警通道，点击右上角「新建通道」配置第一个告警渠道
        </div>
      )}

      <div className="grid grid-cols-2 gap-4">
        {items.map((ch) => (
          <AlertCard key={ch.id} ch={ch} testingId={testingId} onEdit={startEdit} onDelete={handleDelete} onToggle={handleToggle} onTest={handleTest} />
        ))}
      </div>
    </div>
  );
}
