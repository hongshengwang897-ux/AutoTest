import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw, Play, Layers } from "lucide-react";
import { autotestService } from "@/api/services";
import { confirmAction } from "@/components/ConfirmDialog";
import { toast } from "@/components/ui/Toast";
import Modal from "@/components/ui/Modal";
import DataTable, { Tag, TextAction, type Column } from "@/components/ui/DataTable";
import { Field, TextInput, Select, TextArea, Button, PageHeader } from "@/components/ui/Form";
import type { AppTestcase, AppCaseStep, AppAction, AppLocatorStrategy, AppDevice, AppInfo } from "@/types/autotest";

/** 动作选项（与后端 APP_ACTIONS 一致） */
const ACTION_OPTIONS: Array<{ value: AppAction; label: string }> = [
  { value: "launch_app", label: "启动应用" },
  { value: "click", label: "点击" },
  { value: "input", label: "输入文本" },
  { value: "swipe", label: "滑动" },
  { value: "back", label: "返回" },
  { value: "wait", label: "等待" },
  { value: "assert", label: "断言" },
  { value: "screenshot", label: "截图" },
  { value: "close_app", label: "关闭应用" },
];

/** 定位策略选项（与后端 LOCATOR_STRATEGIES 一致） */
const STRATEGY_OPTIONS: Array<{ value: AppLocatorStrategy; label: string }> = [
  { value: "accessibility id", label: "accessibility id（推荐）" },
  { value: "id", label: "id" },
  { value: "xpath", label: "xpath" },
  { value: "class name", label: "class name" },
  { value: "android uiautomator", label: "android uiautomator" },
  { value: "ios predicate string", label: "ios predicate string" },
  { value: "ios class chain", label: "ios class chain" },
];

const LEVELS = ["P0", "P1", "P2", "P3"];

/** 需要定位表达式的动作 */
const NEEDS_LOCATOR: AppAction[] = ["click", "input", "assert"];
/** 需要输入文本的动作 */
const NEEDS_TEXT: AppAction[] = ["input"];

interface FormState {
  name: string; appId: string; level: string; status: string;
  description: string; precondition: string; expectedResult: string;
  steps: AppCaseStep[];
}

const emptyStep = (order: number): AppCaseStep => ({
  order, action: "click", locatorStrategy: "accessibility id",
  locatorValue: "", text: "", timeout: 10, description: "", expectedResult: "",
});

const emptyForm = (): FormState => ({
  name: "", appId: "", level: "P2", status: "draft",
  description: "", precondition: "", expectedResult: "", steps: [emptyStep(1)],
});

/** APP 自动化 — 用例管理（步骤化用例 + 执行入口） */
export default function AppTestCasesManage({
  projectId, moduleId,
}: { projectId: string; moduleId: string }) {
  const [items, setItems] = useState<AppTestcase[]>([]);
  const [devices, setDevices] = useState<AppDevice[]>([]);
  const [apps, setApps] = useState<AppInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AppTestcase | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [runOpen, setRunOpen] = useState(false);
  const [runTarget, setRunTarget] = useState<AppTestcase | null>(null);
  const [runDeviceId, setRunDeviceId] = useState("");
  const [runAppId, setRunAppId] = useState("");
  const [runDryRun, setRunDryRun] = useState(true);
  const [running, setRunning] = useState(false);
  const [runLog, setRunLog] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const res = await autotestService.appAutomation.testcases.list({ projectId, moduleId, search: search || undefined });
    if (res.ok) setItems(res.data.items || []);
    else toast.error(res.error || "加载用例失败");
    setLoading(false);
  }, [projectId, moduleId, search]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    void autotestService.appAutomation.devices.list(projectId).then((r) => {
      if (r.ok) setDevices(r.data.items || []);
    });
    void autotestService.appAutomation.apps.list(projectId).then((r) => {
      if (r.ok) setApps(r.data.items || []);
    });
  }, [projectId]);

  const openNew = () => {
    setEditing(null);
    setForm(emptyForm());
    setErrors({});
    setFormOpen(true);
  };

  const openEdit = (row: AppTestcase) => {
    setEditing(row);
    setForm({
      name: row.name || "", appId: row.appId || "", level: row.level || "P2",
      status: row.status || "draft", description: row.description || "",
      precondition: row.precondition || "", expectedResult: row.expectedResult || "",
      steps: row.steps?.length
        ? row.steps.map((s, i) => ({ ...s, order: i + 1 }))
        : [emptyStep(1)],
    });
    setErrors({});
    setFormOpen(true);
  };

  const setStep = (idx: number, patch: Partial<AppCaseStep>) => {
    setForm((cur) => ({ ...cur, steps: cur.steps.map((s, i) => (i === idx ? { ...s, ...patch } : s)) }));
  };
  const addStep = () => setForm((cur) => ({
    ...cur, steps: [...cur.steps, emptyStep(cur.steps.length + 1)],
  }));
  const removeStep = (idx: number) => setForm((cur) => ({
    ...cur, steps: cur.steps.filter((_, i) => i !== idx).map((s, i) => ({ ...s, order: i + 1 })),
  }));

  const save = async () => {
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = "请输入用例名称";
    const steps = form.steps.filter((s) => s.action);
    if (!steps.length) errs.steps = "请至少添加一个步骤";
    // 前端同步做一遍后端同样的校验，避免明显错误往返
    steps.forEach((s, i) => {
      if (NEEDS_LOCATOR.includes(s.action) && !s.locatorValue.trim()) {
        errs[`step-${i}`] = `第 ${i + 1} 步「${ACTION_OPTIONS.find((a) => a.value === s.action)?.label}」需要填写定位表达式`;
      }
      if (NEEDS_TEXT.includes(s.action) && !s.text.trim()) {
        errs[`step-${i}`] = `第 ${i + 1} 步「输入文本」需要填写输入内容`;
      }
    });
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setSaving(true);
    try {
      const payload = {
        projectId, name: form.name.trim(), appId: form.appId,
        level: form.level as AppTestcase["level"],
        status: form.status, description: form.description, precondition: form.precondition,
        expectedResult: form.expectedResult,
        steps: steps.map((s, i) => ({ ...s, order: i + 1 })),
      };
      const res = editing
        ? await autotestService.appAutomation.testcases.update(editing.id, payload, projectId)
        : await autotestService.appAutomation.testcases.create(payload);
      if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      toast.success(editing ? "用例已更新" : "用例已创建");
      setFormOpen(false);
      void load();
    } finally { setSaving(false); }
  };

  const remove = async (row: AppTestcase) => {
    if (!await confirmAction({ title: "删除用例？", message: `将永久删除「${row.name}」及其步骤。`, confirmLabel: "确认删除" })) return;
    const res = await autotestService.appAutomation.testcases.remove(row.id, projectId);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("用例已删除");
    void load();
  };

  const openRun = (row: AppTestcase) => {
    setRunTarget(row);
    setRunDeviceId(devices[0]?.id || "");
    setRunAppId(row.appId || apps[0]?.id || "");
    setRunDryRun(true);
    setRunLog("");
    setRunOpen(true);
  };

  const run = async () => {
    if (!runTarget) return;
    if (!runDeviceId) { toast.warning("请选择执行设备"); return; }
    setRunning(true);
    setRunLog("");
    try {
      // FIX-C5: 真实执行要等 Appium 逐步跑完，显式传 300000ms 超时，避免 15s 默认值中断同步等待
      const res = await autotestService.appAutomation.runTestcase(runTarget.id, {
        projectId, deviceId: runDeviceId, appId: runAppId || undefined, dryRun: runDryRun,
      }, { timeout: 300000 });
      if (!res.ok) { toast.error(res.error || "执行失败"); setRunLog(res.error || ""); return; }
      setRunLog(res.data.log || "");
      // FIX-C8: 演练（dry-run）记录 status=skipped，与真实执行/失败区分提示
      const st = String(res.data.status);
      toast.success(st === "success" ? "执行成功" : st === "skipped" ? "演练完成（未真实执行）" : "执行完成（有失败步骤）");
    } finally { setRunning(false); }
  };

  const columns: Column<AppTestcase>[] = [
    { key: "name", title: "用例名称", render: (r) => <span className="font-medium">{r.name}</span> },
    {
      key: "appId", title: "所属应用", align: "center",
      render: (r) => {
        const app = apps.find((a) => a.id === r.appId);
        return <span className="text-xs">{app?.name || "—"}</span>;
      },
    },
    { key: "level", title: "等级", align: "center", render: (r) => <Tag color={r.level === "P0" ? "red" : r.level === "P1" ? "orange" : "gray"}>{r.level}</Tag> },
    { key: "steps", title: "步骤数", align: "center", render: (r) => r.steps?.length ?? 0 },
    {
      key: "status", title: "状态", align: "center",
      render: (r) => <Tag color={r.status === "published" ? "green" : "gray"}>{r.status === "published" ? "已发布" : "草稿"}</Tag>,
    },
    {
      key: "run", title: "操作", align: "center", width: "w-28",
      render: (r) => (
        <button
          onClick={(e) => { e.stopPropagation(); openRun(r); }}
          className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline"
        >
          <Play className="w-3 h-3" /> 执行
        </button>
      ),
    },
  ];

  return (
    <div className="h-full flex flex-col">
      <PageHeader
        title="APP 测试用例"
        count={items.length}
        actions={
          <>
            <TextInput
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索用例名称"
              className="!py-1.5 w-40"
              aria-label="搜索用例名称"
            />
            <Button variant="secondary" onClick={() => void load()} className="!py-1.5 !px-2.5" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></Button>
            <Button onClick={openNew} className="!py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 新建用例</Button>
          </>
        }
      />

      <DataTable
        columns={columns}
        rows={items}
        loading={loading}
        emptyText="暂无 APP 用例"
        emptyHint="点击「新建用例」添加步骤化用例"
        onRowClick={openEdit}
        rowActions={(row) => (
          <>
            <TextAction icon={<Play className="w-3.5 h-3.5" />} label="执行" onClick={() => openRun(row)} />
            <TextAction icon={<Pencil className="w-3.5 h-3.5" />} label="编辑" onClick={() => openEdit(row)} />
            <TextAction icon={<Trash2 className="w-3.5 h-3.5" />} label="删除" danger onClick={() => void remove(row)} />
          </>
        )}
      />

      {/* 用例表单 */}
      <Modal
        open={formOpen}
        title={editing ? "编辑 APP 用例" : "新建 APP 用例"}
        onClose={() => setFormOpen(false)}
        width="max-w-4xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)}>取消</Button>
            <Button onClick={() => void save()} loading={saving}>保存</Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <Field label="用例名称" required error={errors.name}>
              <TextInput value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="如：登录-正确密码" />
            </Field>
            <Field label="所属应用">
              <Select value={form.appId} onChange={(e) => setForm({ ...form, appId: e.target.value })}>
                <option value="">未指定</option>
                {apps.map((a) => <option key={a.id} value={a.id}>{a.name}（{a.packageName}）</option>)}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="等级">
                <Select value={form.level} onChange={(e) => setForm({ ...form, level: e.target.value })}>
                  {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
                </Select>
              </Field>
              <Field label="状态">
                <Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  <option value="draft">草稿</option>
                  <option value="published">已发布</option>
                </Select>
              </Field>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="前置条件">
              <TextArea value={form.precondition} onChange={(e) => setForm({ ...form, precondition: e.target.value })} rows={2} placeholder="如：已安装并登录" />
            </Field>
            <Field label="预期结果">
              <TextArea value={form.expectedResult} onChange={(e) => setForm({ ...form, expectedResult: e.target.value })} rows={2} placeholder="如：进入首页" />
            </Field>
          </div>

          {/* 步骤编辑器 */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs font-medium text-text-secondary">
                测试步骤<span className="text-danger">*</span>
              </span>
              <Button variant="secondary" className="!py-1 !px-2 text-[11px]" onClick={addStep}>
                <Plus className="w-3 h-3" /> 添加步骤
              </Button>
            </div>
            {errors.steps && <div className="mb-1.5 text-[11px] text-danger">{errors.steps}</div>}
            <div className="space-y-2">
              {form.steps.map((step, idx) => (
                <div key={idx} className="rounded-lg border border-border/60 bg-bg-elevated/30 p-2.5">
                  <div className="mb-1.5 flex items-center gap-2">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-accent/15 text-[10px] font-medium text-accent">
                      {idx + 1}
                    </span>
                    <span className="text-[11px] text-text-tertiary">步骤 {idx + 1}</span>
                    {errors[`step-${idx}`] && <span className="text-[11px] text-danger">{errors[`step-${idx}`]}</span>}
                    {form.steps.length > 1 && (
                      <button className="ml-auto p-1 text-text-tertiary hover:text-danger" title="删除步骤" onClick={() => removeStep(idx)}>
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    <Field label="动作">
                      <Select value={step.action} onChange={(e) => setStep(idx, { action: e.target.value as AppAction })}>
                        {ACTION_OPTIONS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
                      </Select>
                    </Field>
                    <Field label="定位策略">
                      <Select value={step.locatorStrategy} onChange={(e) => setStep(idx, { locatorStrategy: e.target.value as AppLocatorStrategy })}>
                        {STRATEGY_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                      </Select>
                    </Field>
                    <Field label="定位表达式">
                      <TextInput
                        value={step.locatorValue}
                        onChange={(e) => setStep(idx, { locatorValue: e.target.value })}
                        placeholder={step.action === "assert" ? "待断言元素" : "#loginBtn"}
                        className="font-mono"
                      />
                    </Field>
                    <Field label="超时(秒)">
                      <TextInput type="number" value={step.timeout} onChange={(e) => setStep(idx, { timeout: Number(e.target.value) })} />
                    </Field>
                  </div>
                  {NEEDS_TEXT.includes(step.action) && (
                    <div className="mt-2">
                      <Field label="输入内容">
                        <TextInput value={step.text} onChange={(e) => setStep(idx, { text: e.target.value })} placeholder="要输入的文本" />
                      </Field>
                    </div>
                  )}
                  {/* FIX-C6: 滑动步骤的坐标参数（复用步骤 text 字段承载，后端解析 x1,y1,x2,y2 走真实 W3C actions；留空回退屏幕中央竖向滑动） */}
                  {step.action === "swipe" && (
                    <div className="mt-2">
                      <Field label="滑动坐标" hint="格式 x1,y1,x2,y2（可加第 5 个值作时长毫秒）；留空则按屏幕尺寸中央竖向滑动">
                        <TextInput value={step.text} onChange={(e) => setStep(idx, { text: e.target.value })} placeholder="200,1200,200,400,600" className="font-mono" />
                      </Field>
                    </div>
                  )}
                  {step.action === "assert" && (
                    <div className="mt-2">
                      <Field label="期望文本" hint="留空则只断言元素存在">
                        <TextInput value={step.expectedResult} onChange={(e) => setStep(idx, { expectedResult: e.target.value })} placeholder="期望的元素文本" />
                      </Field>
                    </div>
                  )}
                  <div className="mt-2">
                    <Field label="步骤说明">
                      <TextInput value={step.description} onChange={(e) => setStep(idx, { description: e.target.value })} placeholder="选填，如：点击登录按钮" />
                    </Field>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Modal>

      {/* 执行弹窗 */}
      <Modal
        open={runOpen}
        title={`执行用例 — ${runTarget?.name || ""}`}
        onClose={() => setRunOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setRunOpen(false)}>关闭</Button>
            <Button onClick={() => void run()} loading={running}><Play className="w-3.5 h-3.5" /> 开始执行</Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="执行设备" required>
              <Select value={runDeviceId} onChange={(e) => setRunDeviceId(e.target.value)}>
                <option value="">请选择设备</option>
                {devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}（{d.udid}）{d.isOnline ? " · 在线" : ""}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="被测应用">
              <Select value={runAppId} onChange={(e) => setRunAppId(e.target.value)}>
                <option value="">未指定</option>
                {apps.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </Select>
            </Field>
          </div>
          <label className="flex items-center gap-2 text-xs text-text-secondary cursor-pointer">
            <input type="checkbox" checked={runDryRun} onChange={(e) => setRunDryRun(e.target.checked)} className="w-3.5 h-3.5 accent-accent" />
            演练模式（不连接设备，仅校验步骤并生成执行记录）
          </label>
          {runLog && (
            <div>
              <div className="mb-1 flex items-center gap-1.5 text-xs font-medium text-text-secondary">
                <Layers className="w-3.5 h-3.5" /> 执行日志
              </div>
              <pre className="max-h-64 overflow-auto rounded-lg border border-border/60 bg-bg-elevated/50 p-2.5 text-[11px] leading-relaxed text-text-secondary whitespace-pre-wrap">
                {runLog}
              </pre>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
