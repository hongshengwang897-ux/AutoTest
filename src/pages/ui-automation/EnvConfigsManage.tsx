import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw } from "lucide-react";
import { autotestService } from "@/api/services";
import type { UiEnvConfig } from "@/types/autotest";
import Modal from "@/components/ui/Modal";
import DataTable, { TextAction, Tag } from "@/components/ui/DataTable";
import Popconfirm from "@/components/ui/Popconfirm";
import { toast } from "@/components/ui/Toast";
import { Field, TextInput, TextArea, Select, Checkbox, Button, PageHeader } from "@/components/ui/Form";

/** 环境配置管理 — baseURL / MySQL / 扩展配置（敏感字段后端自动脱敏，AutoTest 模式） */

/** 后端脱敏标记（纯 ASCII，保证回传时能原样识别） */
const SECRET_MASK = "__AUTOTEST_SECRET__"; // dsh-skip-sensitive
/** 展示用掩码 */
const SECRET_DISPLAY = "••••••";

/** 把 JSON 文本中的后端标记替换为展示掩码 */
function toDisplayMask(text: string): string {
  return text.split(SECRET_MASK).join(SECRET_DISPLAY);
}
/** 把展示掩码还原为后端标记（提交时） */
function toBackendMask(text: string): string {
  return text.split(SECRET_DISPLAY).join(SECRET_MASK);
}

export default function EnvConfigsManage({ projectId }: { projectId: string }) {
  const [items, setItems] = useState<UiEnvConfig[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<UiEnvConfig | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    const res = await autotestService.uiEnvConfigs.list({ projectId });
    if (res.ok) setItems(res.data?.items || []);
    else toast.error(res.error || "加载失败");
    setLoading(false);
  }, [projectId]);

  useEffect(() => { void load(); }, [load]);

  const openNew = () => {
    setEditing(null); setErrors({});
    setForm({ name: "", baseUrl: "", isDefault: false, dbType: "mysql", mysqlConfig: "{}", extraConfig: "{}" });
    setShowForm(true);
  };
  const openEdit = (row: UiEnvConfig) => {
    setEditing(row);
    setErrors({});
    setForm({
      name: row.name, baseUrl: row.baseUrl, isDefault: !!row.isDefault, dbType: row.dbType || "mysql",
      mysqlConfig: toDisplayMask(safeStr(row.mysqlConfig)), extraConfig: toDisplayMask(safeStr(row.extraConfig)),
    });
    setShowForm(true);
  };
  const save = async () => {
    if (!String(form.name || "").trim()) { setErrors({ name: "请输入配置名称" }); return; }
    setErrors({});
    setSaving(true);
    try {
      const payload = {
        projectId, name: form.name, baseUrl: form.baseUrl, isDefault: !!form.isDefault, dbType: form.dbType,
        // 展示掩码还原为后端标记；后端据此判定「保持原值不变」
        mysqlConfig: JSON.parse(toBackendMask(form.mysqlConfig || "{}")), extraConfig: JSON.parse(toBackendMask(form.extraConfig || "{}")),
      };
      const res = editing ? await autotestService.uiEnvConfigs.update(editing.id, payload) : await autotestService.uiEnvConfigs.create(payload);
      if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      toast.success(editing ? "已更新" : "已创建"); setShowForm(false); void load();
    } catch { toast.error("JSON 字段格式错误，请检查"); } finally { setSaving(false); }
  };
  const del = async (row: UiEnvConfig) => {
    const res = await autotestService.uiEnvConfigs.remove(row.id);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("已删除"); void load();
  };

  return (
    <div className="h-full flex flex-col">
      <PageHeader
        title="环境配置"
        count={items.length}
        actions={
          <>
            <Button variant="secondary" onClick={() => void load()} className="!py-1.5 !px-2.5" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></Button>
            <Button onClick={openNew} className="!py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 新建</Button>
          </>
        }
      />
      <DataTable
        columns={[
          { key: "name", title: "名称", render: (r) => r.name || "-" },
          { key: "baseUrl", title: "Base URL", render: (r) => r.baseUrl
            ? <span title={r.baseUrl} className="block max-w-xs truncate font-mono text-accent">{r.baseUrl}</span>
            : <span className="text-text-tertiary">-</span> },
          { key: "dbType", title: "DB 类型", render: (r) => r.dbType || "-" },
          { key: "isDefault", title: "默认", render: (r) => <Tag color={r.isDefault ? "green" : "gray"}>{r.isDefault ? "默认" : "—"}</Tag> },
          { key: "dbStatus", title: "DB 读写", render: (r) => { const rw = Number(r.dbRudStatus) === 1; return <Tag color={rw ? "green" : "gray"}>{rw ? "可写" : "只读"}</Tag>; } },
        ]}
        rows={items}
        loading={loading}
        emptyText="暂无环境配置"
        emptyHint="点击右上角「新建」开始"
        pagination
        rowActions={(r) => (
          <>
            <TextAction icon={<Pencil className="w-3 h-3" />} label="编辑" onClick={() => openEdit(r)} />
            <Popconfirm title={`确定删除该环境配置「${r.name}」？`} onConfirm={() => void del(r)}>
              <TextAction icon={<Trash2 className="w-3 h-3" />} label="删除" danger onClick={() => {}} />
            </Popconfirm>
          </>
        )}
      />

      <Modal
        open={showForm}
        title={(editing ? "编辑" : "新建") + "环境配置"}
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
            <Field label="名称" required error={errors.name}><TextInput value={form.name || ""} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="DB 类型">
              <Select value={form.dbType || "mysql"} onChange={(e) => setForm({ ...form, dbType: e.target.value })}>
                {["mysql", "postgres", "sqlite"].map((t) => <option key={t} value={t}>{t}</option>)}
              </Select>
            </Field>
          </div>
          <Field label="Base URL"><TextInput className="font-mono" value={form.baseUrl || ""} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} /></Field>
          <Checkbox label="设为默认环境" checked={!!form.isDefault} onChange={(e) => setForm({ ...form, isDefault: e.target.checked })} />
          {/* mysqlConfig.password 由后端自动脱敏，编辑回显即显示 •••• */}
          <Field label="MySQL 配置（JSON，password 回显为 ••••）"><TextArea rows={5} value={form.mysqlConfig || ""} onChange={(e) => setForm({ ...form, mysqlConfig: e.target.value })} placeholder='{"host":"...","password":"••••"}' /></Field>
          <Field label="扩展配置（JSON，password/token/secret 键运行时自动脱敏）"><TextArea rows={3} value={form.extraConfig || ""} onChange={(e) => setForm({ ...form, extraConfig: e.target.value })} placeholder="{}" /></Field>
        </div>
      </Modal>
    </div>
  );
}

function safeStr(v: unknown): string {
  if (typeof v === "string") return v;
  try { return JSON.stringify(v ?? {}, null, 2); } catch { return "{}"; }
}