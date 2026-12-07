import { useEffect, useState } from "react";
import { Plus, Pencil, Trash2 } from "lucide-react";
import Modal from "@/components/ui/Modal";
import DataTable, { Tag, type Column } from "@/components/ui/DataTable";
import Popconfirm from "@/components/ui/Popconfirm";
import { Field, TextInput, TextArea, Select, Button } from "@/components/ui/Form";
import { toast } from "@/components/ui/Toast";
import { confirmAction } from "@/components/ConfirmDialog";
import { autotestService } from "@/api/services";
import type { TestSuite, FunctionalTestcase } from "@/types/autotest";

interface Props {
  open: boolean;
  projectId: string;
  cases: FunctionalTestcase[];
  onClose: () => void;
}

/** 套件管理弹窗 — 套件列表 + 新建/编辑（组合用例、最大并发数） */
export default function SuiteManageModal({ open, projectId, cases, onClose }: Props) {
  const [suites, setSuites] = useState<TestSuite[]>([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<TestSuite | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<{ name: string; description: string; maxConcurrentTasks: number; caseIds: string[] }>({ name: "", description: "", maxConcurrentTasks: 1, caseIds: [] });
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    const res = await autotestService.testcaseCenter.suites.list(projectId);
    if (res.ok) setSuites(res.data.items || []);
    else toast.error(res.error || "加载套件失败");
    setLoading(false);
  };

  useEffect(() => { if (open) void load(); }, [open, projectId]);

  const openNew = () => {
    setEditing(null);
    setForm({ name: "", description: "", maxConcurrentTasks: 1, caseIds: [] });
    setShowForm(true);
  };
  const openEdit = (suite: TestSuite) => {
    setEditing(suite);
    setForm({ name: suite.name, description: suite.description, maxConcurrentTasks: suite.maxConcurrentTasks, caseIds: [...suite.caseIds] });
    setShowForm(true);
  };

  const save = async () => {
    if (!form.name.trim()) { toast.error("请输入套件名称"); return; }
    setSaving(true);
    try {
      const payload = { projectId, ...form, name: form.name.trim() };
      const res = editing ? await autotestService.testcaseCenter.suites.update(editing.id, payload, projectId) : await autotestService.testcaseCenter.suites.create(payload);
      if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      toast.success(editing ? "套件已更新" : "套件已创建");
      setShowForm(false);
      void load();
    } finally { setSaving(false); }
  };

  const remove = async (suite: TestSuite) => {
    if (!await confirmAction({ title: "删除套件？", message: `将删除套件「${suite.name}」（不影响用例）。`, confirmLabel: "确认删除" })) return;
    const res = await autotestService.testcaseCenter.suites.remove(suite.id, projectId);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("套件已删除");
    void load();
  };

  const toggleCase = (id: string) => {
    setForm((cur) => ({ ...cur, caseIds: cur.caseIds.includes(id) ? cur.caseIds.filter((x) => x !== id) : [...cur.caseIds, id] }));
  };

  const columns: Column<TestSuite>[] = [
    { key: "name", title: "套件名称" },
    { key: "description", title: "描述", render: (r) => <span className="block max-w-xs truncate">{r.description || "—"}</span> },
    { key: "caseCount", title: "用例数", align: "center", render: (r) => <Tag color="blue">{r.caseIds.length}</Tag> },
    { key: "concurrency", title: "最大并发", align: "center", render: (r) => r.maxConcurrentTasks },
  ];

  return (
    <>
      <Modal open={open} title="测试套件管理" onClose={onClose} width="max-w-3xl"
        footer={<Button variant="secondary" onClick={onClose}>关闭</Button>}
      >
        <div className="space-y-3">
          <div className="flex justify-end">
            <Button onClick={openNew} className="!py-1.5"><Plus className="w-3.5 h-3.5" /> 新建套件</Button>
          </div>
          <DataTable
            columns={columns}
            rows={suites}
            loading={loading}
            emptyText="暂无测试套件"
            emptyHint="套件用于组合一批用例批量执行，支持配置最大并发数"
            rowActions={(row) => (
              <>
                <Button variant="secondary" className="!p-1.5" onClick={() => openEdit(row)} title="编辑"><Pencil className="w-3.5 h-3.5" /></Button>
                <Popconfirm title="删除此套件？" okText="删除" onConfirm={() => void remove(row)}>
                  <Button variant="danger" className="!p-1.5" title="删除"><Trash2 className="w-3.5 h-3.5" /></Button>
                </Popconfirm>
              </>
            )}
          />
        </div>
      </Modal>

      <Modal
        open={showForm} title={editing ? "编辑套件" : "新建套件"} onClose={() => setShowForm(false)} width="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowForm(false)}>取消</Button>
            <Button onClick={() => void save()} loading={saving}>保存</Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <Field label="套件名称" required className="col-span-2">
              <TextInput value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={100} placeholder="如：登录模块回归" />
            </Field>
            <Field label="最大并发数" hint="1 为串行，建议 2-5">
              <Select value={String(form.maxConcurrentTasks)} onChange={(e) => setForm({ ...form, maxConcurrentTasks: Math.max(1, Number(e.target.value) || 1) })}>
                {[1, 2, 3, 4, 5, 8, 10].map((n) => <option key={n} value={n}>{n}</option>)}
              </Select>
            </Field>
          </div>
          <Field label="套件描述">
            <TextArea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={2} />
          </Field>
          <Field label={`组合用例（已选 ${form.caseIds.length} 条）`}>
            <div className="max-h-56 overflow-auto rounded border border-border/60 bg-bg-elevated/30 p-2 space-y-0.5">
              {cases.length === 0 && <div className="py-4 text-center text-[11px] text-text-tertiary">暂无用例，请先创建</div>}
              {cases.map((c) => (
                <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs hover:bg-bg-elevated">
                  <input type="checkbox" className="w-3.5 h-3.5 accent-accent" checked={form.caseIds.includes(c.id)} onChange={() => toggleCase(c.id)} />
                  <span className="flex-1 truncate text-text-secondary">{c.name}</span>
                  <Tag color="gray">{c.level}</Tag>
                </label>
              ))}
            </div>
          </Field>
        </div>
      </Modal>
    </>
  );
}
