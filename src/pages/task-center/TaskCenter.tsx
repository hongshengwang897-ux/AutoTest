import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CalendarClock, Play, Pencil, Trash2, ListChecks, RefreshCw, FileText, Plus, Search, Activity, Smartphone } from "lucide-react";
import { autotestService, environmentsService, performanceTestsService } from "@/api/services";
import type { ScheduledTask, TaskExecution, ScheduleType, TaskModule, TaskProgress, CaseProgressItem } from "@/types/autotest";
import Modal from "@/components/ui/Modal";
import DataTable, { TextAction, Tag, type Column } from "@/components/ui/DataTable";
import Popconfirm from "@/components/ui/Popconfirm";
import { toast } from "@/components/ui/Toast";
import { confirmAction } from "@/components/ConfirmDialog";
import { Field, TextInput, TextArea, Select, Button, PageHeader, Switch } from "@/components/ui/Form";

const WEEKDAYS = [
  { value: 0, label: "周一" }, { value: 1, label: "周二" }, { value: 2, label: "周三" },
  { value: 3, label: "周四" }, { value: 4, label: "周五" }, { value: 5, label: "周六" },
  { value: 6, label: "周日" },
];

/** 任务中心四大模块的展示元数据（标签配色 + 名称） */
const MODULE_META: Record<TaskModule, { label: string; color: "blue" | "cyan" | "green" | "orange" | "gray" | "red" | "pink" }> = {
  ui_automation: { label: "UI 自动化", color: "blue" },
  test_suite: { label: "接口任务套件", color: "pink" },
  performance: { label: "性能测试", color: "cyan" },
  app: { label: "APP 自动化", color: "green" },
};

function emptyForm() {
  return {
    name: "", description: "", module: "ui_automation" as TaskModule, executionTarget: "actuator",
    scheduleType: "daily" as ScheduleType, onceDatetime: "", dailyTime: "08:00",
    weeklyDays: [] as number[], weeklyTime: "08:00", hourlyMinute: 0,
    retryEnabled: false, retryCount: 3, retryInterval: 2,
    autoHealEnabled: false, healCaseLimit: 5,
    testSuiteId: "", uiTestcaseIds: [] as string[],
    apiCaseIds: [] as string[], performanceScenarioIds: [] as string[],
    appTestcaseIds: [] as string[], appDeviceId: "",
    actuatorId: "",
    environmentId: "", // FIX-A3：执行环境（选填，空=使用步骤自带环境）
  };
}
type FormState = ReturnType<typeof emptyForm>;

function formatDateTime(iso: string) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("zh-CN", { hour12: false });
}

/** 任务中心 — 定时任务配置 + 执行记录 */
export default function TaskCenter({ projectId }: { projectId: string }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const prefillDoneRef = useRef(false);
  const [tasks, setTasks] = useState<ScheduledTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [moduleFilter, setModuleFilter] = useState("");

  // 表单弹窗
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ScheduledTask | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [saving, setSaving] = useState(false);

  // 执行记录抽屉
  const [execOpen, setExecOpen] = useState(false);
  const [currentTask, setCurrentTask] = useState<ScheduledTask | null>(null);
  const [executions, setExecutions] = useState<TaskExecution[]>([]);
  const [execLoading, setExecLoading] = useState(false);

  // 日志弹窗
  const [logOpen, setLogOpen] = useState(false);
  const [logTitle, setLogTitle] = useState("");
  const [logContent, setLogContent] = useState("");
  const [logLoading, setLogLoading] = useState(false);

  // 可选项（UI 用例 / 接口用例 / 性能场景 / 任务套件 / 执行环境）
  const [uiCases, setUiCases] = useState<{ id: string; name: string }[]>([]);
  const [apiCases, setApiCases] = useState<{ id: string; name: string }[]>([]);
  const [performanceScenarios, setPerformanceScenarios] = useState<{ id: string; name: string }[]>([]);
  const [appCases, setAppCases] = useState<{ id: string; name: string }[]>([]);
  const [appDevices, setAppDevices] = useState<{ id: string; name: string }[]>([]);
  const [suites, setSuites] = useState<{ id: string; name: string }[]>([]);
  const [environments, setEnvironments] = useState<{ id: string; name: string }[]>([]);

  // 计划进度弹窗
  const [progressOpen, setProgressOpen] = useState(false);
  const [progressTask, setProgressTask] = useState<ScheduledTask | null>(null);
  const [progress, setProgress] = useState<TaskProgress | null>(null);
  const [progressLoading, setProgressLoading] = useState(false);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    const params: Record<string, string> = { projectId };
    if (search) params.search = search;
    if (statusFilter) params.status = statusFilter;
    if (moduleFilter) params.module = moduleFilter;
    const res = await autotestService.scheduledTasks.list(params);
    if (res.ok) setTasks(res.data.items || []);
    else toast.error(res.error || "加载任务列表失败");
    setLoading(false);
  }, [projectId, search, statusFilter, moduleFilter]);

  const loadOptions = useCallback(async () => {
    // FIX-A3：执行环境下拉数据来自既有 environments 列表接口（选填）
    const [cRes, sRes, envRes, apiRes, perfRes, appCaseRes, appDevRes] = await Promise.all([
      autotestService.uiTestcases.list({ projectId }),
      autotestService.apiTaskSuites.list({ projectId }),
      environmentsService.list(),
      autotestService.apiTestcases.list({ projectId }),
      performanceTestsService.listScenarios(),
      autotestService.appAutomation.testcases.list({ projectId }),
      autotestService.appAutomation.devices.list(projectId),
    ]);
    if (cRes.ok) setUiCases((cRes.data.items || []).map((c) => ({ id: c.id, name: c.name })));
    if (sRes.ok) setSuites((sRes.data.items || []).map((s) => ({ id: s.id, name: s.name })));
    if (envRes.ok) setEnvironments((envRes.data.items || []).map((e) => ({ id: e.id, name: e.name })));
    if (apiRes.ok) setApiCases((apiRes.data.items || []).map((c) => ({ id: c.id, name: c.name })));
    if (perfRes.ok) setPerformanceScenarios((perfRes.data.items || []).map((s) => ({ id: s.id, name: s.name })));
    if (appCaseRes.ok) setAppCases((appCaseRes.data.items || []).map((c) => ({ id: c.id, name: c.name })));
    if (appDevRes.ok) setAppDevices((appDevRes.data.items || []).map((d) => ({ id: d.id, name: d.name || d.deviceName || d.udid || d.id })));
  }, [projectId]);

  useEffect(() => { void loadTasks(); }, [loadTasks]);
  useEffect(() => { void loadOptions(); }, [loadOptions]);

  // 打通入口：从「接口自动化 → 测试任务」跳转过来时预填创建表单（等套件下拉数据就绪后再打开）
  useEffect(() => {
    if (prefillDoneRef.current) return;
    if (searchParams.get("create") !== "1") return;
    if (searchParams.get("module") !== "test_suite") return;
    const suiteId = searchParams.get("suiteId") || "";
    if (!suiteId) return;
    if (!suites.some((s) => s.id === suiteId)) return; // 套件下拉数据未就绪，等下一轮
    const suiteName = searchParams.get("suiteName") || "";
    prefillDoneRef.current = true;
    setEditing(null);
    setForm({
      ...emptyForm(),
      name: suiteName ? `${suiteName}（定时）` : "",
      module: "test_suite",
      testSuiteId: suiteId,
      scheduleType: "daily",
      dailyTime: "08:00",
    });
    setFormOpen(true);
    setSearchParams({}, { replace: true });
    toast.info("已带入接口任务套件，请完善调度策略后保存");
  }, [searchParams, suites, setSearchParams]);

  // ── 表单 ──
  const openCreate = () => { setEditing(null); setForm(emptyForm()); setFormOpen(true); };
  const openEdit = (task: ScheduledTask) => {
    setEditing(task);
    setForm({
      name: task.name, description: task.description, module: task.module, executionTarget: task.executionTarget,
      scheduleType: task.scheduleType, onceDatetime: task.onceDatetime ? task.onceDatetime.slice(0, 16) : "",
      dailyTime: task.dailyTime || "08:00", weeklyDays: task.weeklyDays || [], weeklyTime: task.weeklyTime || "08:00",
      hourlyMinute: task.hourlyMinute, retryEnabled: task.retryEnabled, retryCount: task.retryCount,
      retryInterval: task.retryInterval, autoHealEnabled: task.autoHealEnabled, healCaseLimit: task.healCaseLimit,
      testSuiteId: task.testSuiteId, uiTestcaseIds: task.uiTestcaseIds || [],
      apiCaseIds: task.apiCaseIds || [], performanceScenarioIds: task.performanceScenarioIds || [],
      appTestcaseIds: task.appTestcaseIds || [], appDeviceId: task.appDeviceId || "",
      actuatorId: task.actuatorId,
      // FIX-A3：回填执行环境（ScheduledTask 契约暂未声明该字段，局部兼容读取）
      environmentId: (task as ScheduledTask & { environmentId?: string }).environmentId || "",
    });
    setFormOpen(true);
  };

  const validate = (): string | null => {
    if (!form.name.trim()) return "请输入任务名称";
    if (form.module === "test_suite" && !form.testSuiteId) return "请选择测试套件";
    if (form.module === "ui_automation" && form.uiTestcaseIds.length === 0) return "请选择至少一个 UI 用例";
    if (form.module === "performance" && form.performanceScenarioIds.length === 0) return "请选择至少一个性能场景";
    if (form.module === "app" && form.appTestcaseIds.length === 0) return "请选择至少一个 APP 用例";
    if (form.module === "app" && !form.appDeviceId) return "请选择 APP 执行设备";
    if (form.scheduleType === "once" && !form.onceDatetime) return "请选择一次性执行时间";
    if (form.scheduleType === "daily" && !form.dailyTime) return "请选择每天执行时间";
    if (form.scheduleType === "weekly" && form.weeklyDays.length === 0) return "请至少选择一个执行日";
    if (form.scheduleType === "weekly" && !form.weeklyTime) return "请选择每周执行时间";
    return null;
  };

  const handleSave = async () => {
    const err = validate();
    if (err) { toast.error(err); return; }
    setSaving(true);
    const payload = { projectId, ...form, name: form.name.trim() };
    const res = editing
      ? await autotestService.scheduledTasks.update(editing.id, payload, projectId)
      : await autotestService.scheduledTasks.create(payload);
    setSaving(false);
    if (!res.ok) { toast.error(res.error || "保存失败"); return; }
    toast.success(editing ? "任务已更新" : "任务已创建");
    setFormOpen(false);
    void loadTasks();
  };

  // ── 状态开关 ──
  const handleToggle = async (task: ScheduledTask, enabled: boolean) => {
    const res = enabled ? await autotestService.scheduledTasks.enable(task.id, projectId) : await autotestService.scheduledTasks.disable(task.id, projectId);
    if (!res.ok) { toast.error(res.error || "操作失败"); return; }
    toast.success(enabled ? "任务已启用" : "任务已关闭");
    void loadTasks();
  };

  // ── 立即执行 ──
  const handleRunNow = async (task: ScheduledTask) => {
    const res = await autotestService.scheduledTasks.runNow(task.id, projectId);
    if (!res.ok) { toast.error(res.error || "执行失败"); return; }
    toast.success("任务已提交执行");
    void loadTasks();
  };

  // ── 删除 ──
  const handleDelete = async (task: ScheduledTask) => {
    if (!await confirmAction({ title: "删除此任务？", message: `将永久删除定时任务「${task.name}」。`, confirmLabel: "确认删除" })) return;
    const res = await autotestService.scheduledTasks.remove(task.id, projectId);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("任务已删除");
    void loadTasks();
  };

  // ── 执行记录 ──
  const openExecutions = (task: ScheduledTask) => {
    setCurrentTask(task);
    setExecOpen(true);
    void loadExecutions(task.id);
  };
  const loadExecutions = async (taskId: string) => {
    setExecLoading(true);
    const res = await autotestService.scheduledTasks.executions(taskId, projectId);
    if (res.ok) setExecutions(res.data.items || []);
    else toast.error(res.error || "加载执行记录失败");
    setExecLoading(false);
  };

  const viewLog = async (exec: TaskExecution) => {
    setLogTitle(`执行日志 - ${exec.executionId}`);
    setLogContent("");
    setLogOpen(true);
    setLogLoading(true);
    const res = await autotestService.taskExecutionLog(exec.id, projectId);
    setLogLoading(false);
    if (!res.ok) { toast.error(res.error || "加载日志失败"); return; }
    const parts = [res.data.log];
    if (res.data.errorMessage) parts.push(`错误: ${res.data.errorMessage}`);
    setLogContent(parts.filter(Boolean).join("\n\n") || "（无日志）");
  };

  const deleteExecution = async (exec: TaskExecution) => {
    const res = await autotestService.removeTaskExecution(exec.id, projectId);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("记录已删除");
    if (currentTask) void loadExecutions(currentTask.id);
  };

  const toggleWeekday = (day: number) => {
    setForm((cur) => ({
      ...cur,
      weeklyDays: cur.weeklyDays.includes(day) ? cur.weeklyDays.filter((d) => d !== day) : [...cur.weeklyDays, day].sort((a, b) => a - b),
    }));
  };

  const toggleUiCase = (id: string) => {
    setForm((cur) => ({
      ...cur,
      uiTestcaseIds: cur.uiTestcaseIds.includes(id) ? cur.uiTestcaseIds.filter((x) => x !== id) : [...cur.uiTestcaseIds, id],
    }));
  };

  const toggleApiCase = (id: string) => {
    setForm((cur) => ({
      ...cur,
      apiCaseIds: cur.apiCaseIds.includes(id) ? cur.apiCaseIds.filter((x) => x !== id) : [...cur.apiCaseIds, id],
    }));
  };

  const togglePerformanceScenario = (id: string) => {
    setForm((cur) => ({
      ...cur,
      performanceScenarioIds: cur.performanceScenarioIds.includes(id) ? cur.performanceScenarioIds.filter((x) => x !== id) : [...cur.performanceScenarioIds, id],
    }));
  };

  const toggleAppCase = (id: string) => {
    setForm((cur) => ({
      ...cur,
      appTestcaseIds: cur.appTestcaseIds.includes(id) ? cur.appTestcaseIds.filter((x) => x !== id) : [...cur.appTestcaseIds, id],
    }));
  };

  // ── 计划进度 ──
  const openProgress = async (task: ScheduledTask) => {
    setProgressTask(task);
    setProgress(null);
    setProgressOpen(true);
    setProgressLoading(true);
    const res = await autotestService.scheduledTasks.progress(task.id, projectId);
    setProgressLoading(false);
    if (!res.ok) { toast.error(res.error || "加载计划进度失败"); return; }
    setProgress(res.data);
  };

  const caseStatusLabel = (status: string) => {
    if (status === "passed") return "通过";
    if (status === "failed") return "失败";
    if (status === "pending") return "待执行";
    return status;
  };

  const caseStatusColor = (status: string) => {
    if (status === "passed") return "text-success";
    if (status === "failed") return "text-danger";
    if (status === "pending") return "text-text-tertiary";
    return "text-text-secondary";
  };

  const renderProgressGroup = (title: string, items: CaseProgressItem[]) => (
    <div>
      <div className="mb-1 text-xs font-medium text-text-secondary">{title}（{items.length}）</div>
      {items.length === 0 ? (
        <div className="rounded border border-border/60 bg-bg-elevated/40 px-2 py-1.5 text-[11px] text-text-tertiary">无关联目标</div>
      ) : (
        <div className="max-h-32 overflow-auto rounded border border-border/60 bg-bg-elevated/40">
          {items.map((item) => (
            <div key={item.id} className="flex items-center justify-between border-b border-border/40 px-2 py-1 text-xs last:border-b-0">
              <span className="font-mono text-text">{item.id}</span>
              <span className={caseStatusColor(item.status)}>{caseStatusLabel(item.status)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const columns: Column<ScheduledTask>[] = [
    { key: "name", title: "任务名称", render: (r) => <span className="font-medium text-text">{r.name}</span> },
    {
      key: "module", title: "所属模块", align: "center",
      render: (r) => {
        const m = MODULE_META[r.module] || MODULE_META.ui_automation;
        return <Tag color={m.color}>{m.label}</Tag>;
      },
    },
    { key: "schedule", title: "调度策略", render: (r) => <span className="text-text-secondary">{r.scheduleDisplay || r.scheduleType}</span> },
    {
      key: "status", title: "状态", align: "center",
      render: (r) => {
        const enabled = r.status === "running";
        return (
          <div className="inline-flex items-center gap-2" title={enabled ? "已启用：按调度策略自动执行" : "已停用：不参与调度，可手动执行"}>
            <Switch checked={enabled} onChange={(v) => void handleToggle(r, v)} />
            <span className={`text-xs font-medium ${enabled ? "text-success" : "text-text-tertiary"}`}>{enabled ? "已启用" : "已停用"}</span>
          </div>
        );
      },
    },
    { key: "lastRunAt", title: "最近执行", align: "center", render: (r) => <span className="text-text-tertiary">{formatDateTime(r.lastRunAt)}</span> },
    { key: "nextRunAt", title: "下次执行", align: "center", render: (r) => <span className="text-text-tertiary">{formatDateTime(r.nextRunAt)}</span> },
  ];

  const execColumns: Column<TaskExecution>[] = useMemo(() => [
    { key: "executionId", title: "执行 ID", render: (r) => <span className="font-mono text-accent">{r.executionId}</span> },
    { key: "triggerType", title: "触发方式", align: "center", render: (r) => <Tag color="gray">{r.triggerType === "scheduled" ? "定时调度" : r.triggerType === "manual" ? "手动执行" : "API 触发"}</Tag> },
    {
      key: "status", title: "状态", align: "center",
      render: (r) => {
        const color = r.status === "success" ? "green" : r.status === "failed" ? "red" : "blue";
        const label = r.status === "success" ? "成功" : r.status === "failed" ? "失败" : "执行中";
        return <Tag color={color as any}>{label}</Tag>;
      },
    },
    { key: "startedAt", title: "开始时间", align: "center", render: (r) => <span className="text-text-tertiary">{formatDateTime(r.startedAt)}</span> },
    { key: "duration", title: "耗时", align: "center", render: (r) => <span className="text-text-tertiary">{r.duration || "—"}</span> },
  ], []);

  return (
    <div className="h-full flex flex-col gap-3">
      <PageHeader
        title="任务中心"
        count={tasks.length}
        actions={
          <>
            <div className="relative">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-tertiary" />
              <input
                value={search} onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索任务名称" className="input pl-7 w-44 !py-1.5"
                aria-label="搜索任务名称"
              />
            </div>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="input !py-1.5 w-28" aria-label="状态筛选">
              <option value="">全部状态</option>
              <option value="running">已启用</option>
              <option value="disabled">未启用</option>
            </select>
            <select value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)} className="input !py-1.5 w-32" aria-label="模块筛选">
              <option value="">全部模块</option>
              <option value="ui_automation">UI 自动化</option>
              <option value="test_suite">接口任务套件</option>
              <option value="performance">性能测试</option>
              <option value="app">APP 自动化</option>
            </select>
            <Button variant="secondary" onClick={() => void loadTasks()} className="!py-1.5"><RefreshCw className="w-3.5 h-3.5" /></Button>
            <Button onClick={openCreate} className="!py-1.5"><Plus className="w-3.5 h-3.5" /> 新建任务</Button>
          </>
        }
      />

      <DataTable
        columns={columns}
        rows={tasks}
        loading={loading}
        emptyText="暂无定时任务"
        emptyHint="点击「新建任务」创建第一个定时任务"
        pagination
        rowActions={(row) => (
          <>
            <TextAction icon={<Play className="w-3.5 h-3.5" />} label="执行" onClick={() => void handleRunNow(row)} />
            <TextAction icon={<ListChecks className="w-3.5 h-3.5" />} label="记录" onClick={() => openExecutions(row)} />
            <TextAction icon={<Activity className="w-3.5 h-3.5" />} label="进度" onClick={() => void openProgress(row)} />
            <TextAction icon={<Pencil className="w-3.5 h-3.5" />} label="编辑" onClick={() => openEdit(row)} />
            <Popconfirm title="删除此任务？" okText="删除" onConfirm={() => void handleDelete(row)}>
              <TextAction icon={<Trash2 className="w-3.5 h-3.5" />} label="删除" danger onClick={() => {}} />
            </Popconfirm>
          </>
        )}
      />

      {/* 新建 / 编辑任务表单 */}
      <Modal
        open={formOpen} title={editing ? "编辑定时任务" : "新建定时任务"} onClose={() => setFormOpen(false)}
        width="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)}>取消</Button>
            <Button onClick={() => void handleSave()} loading={saving}>保存</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="任务名称" required>
            <TextInput value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={50} placeholder="如 UI-登录页-每日" />
          </Field>
          <Field label="任务描述">
            <TextArea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={2} maxLength={200} />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="所属模块" required>
              <Select value={form.module} onChange={(e) => {
                const mod = e.target.value as TaskModule;
                setForm({
                  ...form, module: mod, testSuiteId: "", uiTestcaseIds: [],
                  apiCaseIds: [], performanceScenarioIds: [], appTestcaseIds: [], appDeviceId: "",
                  autoHealEnabled: false,
                });
              }}>
                {(Object.keys(MODULE_META) as TaskModule[]).map((m) => <option key={m} value={m}>{MODULE_META[m].label}</option>)}
              </Select>
            </Field>

            {form.module === "test_suite" && (
              <Field label="选择测试套件" required>
                <Select value={form.testSuiteId} onChange={(e) => setForm({ ...form, testSuiteId: e.target.value })}>
                  <option value="">请选择测试套件</option>
                  {suites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              </Field>
            )}
            {form.module === "ui_automation" && (
              <Field label="选择 UI 用例" required hint={form.uiTestcaseIds.length ? `已选 ${form.uiTestcaseIds.length} 个用例` : "点击下方用例进行选择"}>
                <div className="max-h-28 overflow-auto rounded border border-border/60 bg-bg-elevated/40 p-2 space-y-1">
                  {uiCases.length === 0 && <div className="text-[11px] text-text-tertiary">暂无 UI 用例</div>}
                  {uiCases.map((c) => (
                    <button key={c.id} type="button" onClick={() => toggleUiCase(c.id)}
                      className={`block w-full text-left rounded px-2 py-1 text-xs transition-colors ${form.uiTestcaseIds.includes(c.id) ? "bg-accent/15 text-accent" : "text-text-secondary hover:bg-bg-elevated"}`}>
                      {c.name}
                    </button>
                  ))}
                </div>
              </Field>
            )}
            {form.module === "app" && (
              <Field label="执行设备" required hint="APP 用例将在该设备上执行">
                <Select value={form.appDeviceId} onChange={(e) => setForm({ ...form, appDeviceId: e.target.value })}>
                  <option value="">请选择执行设备</option>
                  {appDevices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </Select>
              </Field>
            )}
          </div>

          {form.module === "ui_automation" && (
            <>
              <Field label="接口用例（跨场景，选填）" hint={form.apiCaseIds.length ? `已选 ${form.apiCaseIds.length} 个接口用例` : "点击下方用例进行选择（可多选，选填）"}>
                <div className="max-h-28 overflow-auto rounded border border-border/60 bg-bg-elevated/40 p-2 space-y-1">
                  {apiCases.length === 0 && <div className="text-[11px] text-text-tertiary">暂无接口用例</div>}
                  {apiCases.map((c) => (
                    <button key={c.id} type="button" onClick={() => toggleApiCase(c.id)}
                      className={`block w-full text-left rounded px-2 py-1 text-xs transition-colors ${form.apiCaseIds.includes(c.id) ? "bg-accent/15 text-accent" : "text-text-secondary hover:bg-bg-elevated"}`}>
                      {c.name}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="性能场景（跨场景，选填）" hint={form.performanceScenarioIds.length ? `已选 ${form.performanceScenarioIds.length} 个性能场景` : "点击下方场景进行选择（可多选，选填）"}>
                <div className="max-h-28 overflow-auto rounded border border-border/60 bg-bg-elevated/40 p-2 space-y-1">
                  {performanceScenarios.length === 0 && <div className="text-[11px] text-text-tertiary">暂无性能场景</div>}
                  {performanceScenarios.map((s) => (
                    <button key={s.id} type="button" onClick={() => togglePerformanceScenario(s.id)}
                      className={`block w-full text-left rounded px-2 py-1 text-xs transition-colors ${form.performanceScenarioIds.includes(s.id) ? "bg-accent/15 text-accent" : "text-text-secondary hover:bg-bg-elevated"}`}>
                      {s.name}
                    </button>
                  ))}
                </div>
              </Field>
            </>
          )}

          {form.module === "performance" && (
            <Field label="选择性能场景" required hint={form.performanceScenarioIds.length ? `已选 ${form.performanceScenarioIds.length} 个场景` : "点击下方场景进行选择（可多选）"}>
              <div className="max-h-32 overflow-auto rounded border border-border/60 bg-bg-elevated/40 p-2 space-y-1">
                {performanceScenarios.length === 0 && <div className="text-[11px] text-text-tertiary">暂无性能场景</div>}
                {performanceScenarios.map((s) => (
                  <button key={s.id} type="button" onClick={() => togglePerformanceScenario(s.id)}
                    className={`block w-full text-left rounded px-2 py-1 text-xs transition-colors ${form.performanceScenarioIds.includes(s.id) ? "bg-accent/15 text-accent" : "text-text-secondary hover:bg-bg-elevated"}`}>
                    {s.name}
                  </button>
                ))}
              </div>
            </Field>
          )}

          {form.module === "app" && (
            <Field label="选择 APP 用例" required hint={form.appTestcaseIds.length ? `已选 ${form.appTestcaseIds.length} 个用例` : "点击下方用例进行选择（可多选）"}>
              <div className="max-h-32 overflow-auto rounded border border-border/60 bg-bg-elevated/40 p-2 space-y-1">
                {appCases.length === 0 && <div className="text-[11px] text-text-tertiary">暂无 APP 用例</div>}
                {appCases.map((c) => (
                  <button key={c.id} type="button" onClick={() => toggleAppCase(c.id)}
                    className={`block w-full text-left rounded px-2 py-1 text-xs transition-colors ${form.appTestcaseIds.includes(c.id) ? "bg-accent/15 text-accent" : "text-text-secondary hover:bg-bg-elevated"}`}>
                    {c.name}
                  </button>
                ))}
              </div>
            </Field>
          )}

          {/* FIX-A3：执行环境（选填，留空=使用用例/步骤自带环境），保存到 scheduled_tasks.environment_id */}
          <Field label="执行环境" hint="选填；留空则使用用例/步骤自带环境">
            <Select value={form.environmentId} onChange={(e) => setForm({ ...form, environmentId: e.target.value })}>
              <option value="">使用步骤自带环境</option>
              {environments.map((env) => <option key={env.id} value={env.id}>{env.name}</option>)}
            </Select>
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="调度策略" required>
              <Select value={form.scheduleType} onChange={(e) => setForm({ ...form, scheduleType: e.target.value as ScheduleType })}>
                <option value="once">仅执行一次</option>
                <option value="hourly">每小时</option>
                <option value="daily">每天</option>
                <option value="weekly">每周</option>
              </Select>
            </Field>

            {form.scheduleType === "once" && (
              <Field label="执行时间" required>
                <TextInput type="datetime-local" value={form.onceDatetime} onChange={(e) => setForm({ ...form, onceDatetime: e.target.value })} />
              </Field>
            )}
            {form.scheduleType === "daily" && (
              <Field label="每天执行时间" required>
                <TextInput type="time" value={form.dailyTime} onChange={(e) => setForm({ ...form, dailyTime: e.target.value })} />
              </Field>
            )}
            {form.scheduleType === "hourly" && (
              <Field label="第几分钟执行" required hint="0-59 分钟">
                <TextInput type="number" min={0} max={59} value={form.hourlyMinute} onChange={(e) => setForm({ ...form, hourlyMinute: Math.min(59, Math.max(0, Number(e.target.value) || 0)) })} />
              </Field>
            )}
            {form.scheduleType === "weekly" && (
              <Field label="每周执行时间" required>
                <TextInput type="time" value={form.weeklyTime} onChange={(e) => setForm({ ...form, weeklyTime: e.target.value })} />
              </Field>
            )}
          </div>

          {form.scheduleType === "weekly" && (
            <Field label="选择星期" required>
              <div className="flex flex-wrap gap-1.5">
                {WEEKDAYS.map((d) => (
                  <button key={d.value} type="button" onClick={() => toggleWeekday(d.value)}
                    className={`rounded border px-2.5 py-1 text-xs transition-colors ${form.weeklyDays.includes(d.value) ? "border-accent bg-accent/15 text-accent" : "border-border/60 bg-bg-elevated text-text-tertiary hover:text-accent"}`}>
                    {d.label}
                  </button>
                ))}
              </div>
            </Field>
          )}

          <div className="rounded-lg border border-border/60 bg-bg-elevated/30 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-text-secondary">失败重试</span>
              <Switch checked={form.retryEnabled} onChange={(v) => setForm({ ...form, retryEnabled: v })} />
            </div>
            {form.retryEnabled && (
              <div className="grid grid-cols-2 gap-3 pt-1">
                <Field label="重试次数" hint="1-5 次">
                  <TextInput type="number" min={1} max={5} value={form.retryCount} onChange={(e) => setForm({ ...form, retryCount: Math.min(5, Math.max(1, Number(e.target.value) || 1)) })} />
                </Field>
                <Field label="重试间隔" hint="1-30 分钟">
                  <TextInput type="number" min={1} max={30} value={form.retryInterval} onChange={(e) => setForm({ ...form, retryInterval: Math.min(30, Math.max(1, Number(e.target.value) || 1)) })} />
                </Field>
              </div>
            )}
          </div>

          {form.module === "ui_automation" && (
            <div className="rounded-lg border border-border/60 bg-bg-elevated/30 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-text-secondary">失败自动自愈</span>
                {/* FIX-A12：自愈能力开发中，开关禁用避免误配置（原 healCaseLimit 输入一并隐藏） */}
                <Switch checked={form.autoHealEnabled} disabled onChange={() => {}} />
              </div>
              <div className="text-[11px] text-text-tertiary">自愈能力开发中，暂不可开启</div>
            </div>
          )}
        </div>
      </Modal>

      {/* 执行记录抽屉 */}
      <Modal open={execOpen} title={`执行记录 - ${currentTask?.name || ""}`} onClose={() => setExecOpen(false)} width="max-w-4xl">
        <DataTable
          columns={execColumns}
          rows={executions}
          loading={execLoading}
          emptyText="暂无执行记录"
          rowActions={(row) => (
            <>
              <TextAction icon={<FileText className="w-3.5 h-3.5" />} label="日志" onClick={() => void viewLog(row)} />
              <Popconfirm title="删除此记录？" okText="删除" onConfirm={() => void deleteExecution(row)}>
                <TextAction icon={<Trash2 className="w-3.5 h-3.5" />} label="删除" danger onClick={() => {}} />
              </Popconfirm>
            </>
          )}
        />
      </Modal>

      {/* 执行日志弹窗 */}
      <Modal open={logOpen} title={logTitle} onClose={() => setLogOpen(false)} width="max-w-2xl">
        {logLoading ? (
          <div className="py-10 text-center text-xs text-text-tertiary">加载中…</div>
        ) : (
          <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded bg-bg-elevated/50 p-3 font-mono text-[11px] text-text-secondary">{logContent}</pre>
        )}
      </Modal>

      {/* 计划进度弹窗 */}
      <Modal open={progressOpen} title={`计划进度 - ${progressTask?.name || ""}`} onClose={() => setProgressOpen(false)} width="max-w-2xl">
        {progressLoading ? (
          <div className="py-10 text-center text-xs text-text-tertiary">加载中…</div>
        ) : !progress ? (
          <div className="py-10 text-center text-xs text-text-tertiary">暂无进度数据</div>
        ) : progress.total === 0 ? (
          <div className="py-8 text-center text-xs text-text-tertiary">
            暂无关联目标（无关联目标时通过率按 100% 计）
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-5 gap-2">
              <div className="rounded bg-bg-elevated/50 p-2 text-center">
                <div className="text-base font-semibold text-text">{progress.total}</div>
                <div className="text-[10px] text-text-tertiary">总目标</div>
              </div>
              <div className="rounded bg-bg-elevated/50 p-2 text-center">
                <div className="text-base font-semibold text-success">{progress.passed}</div>
                <div className="text-[10px] text-text-tertiary">通过</div>
              </div>
              <div className="rounded bg-bg-elevated/50 p-2 text-center">
                <div className="text-base font-semibold text-danger">{progress.failed}</div>
                <div className="text-[10px] text-text-tertiary">失败</div>
              </div>
              <div className="rounded bg-bg-elevated/50 p-2 text-center">
                <div className="text-base font-semibold text-text-secondary">{progress.pending}</div>
                <div className="text-[10px] text-text-tertiary">待执行</div>
              </div>
              <div className="rounded bg-bg-elevated/50 p-2 text-center">
                <div className="text-base font-semibold text-accent">{progress.passRate}%</div>
                <div className="text-[10px] text-text-tertiary">通过率</div>
              </div>
            </div>
            <div className="space-y-3">
              {renderProgressGroup("UI 用例", progress.uiCases || [])}
              {renderProgressGroup("接口用例", progress.apiCases || [])}
              {renderProgressGroup("性能场景", progress.performance || [])}
              {renderProgressGroup("APP 用例", progress.appCases || [])}
            </div>
          </div>
        )}
      </Modal>

      {/* 空项目提示图标（视觉占位，与其它页签一致） */}
      {!projectId && <CalendarClock className="hidden" />}
    </div>
  );
}
