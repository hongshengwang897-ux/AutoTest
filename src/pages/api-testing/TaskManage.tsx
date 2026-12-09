import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Clock, Play, Plus, RefreshCw, Trash2 } from "lucide-react";
import { autotestService } from "@/api/services";
import { post, del, get } from "@/api/client";
import { API } from "@/api/endpoints";
import DataTable, { Tag, TextAction, type Column } from "@/components/ui/DataTable";
import Popconfirm from "@/components/ui/Popconfirm";
import { Field, Select, Button } from "@/components/ui/Form";
import { toast } from "@/components/ui/Toast";
import { promptAction } from "@/components/PromptDialog";
import type { ApiTaskSuite } from "@/types/autotest";

interface SuiteCaseRow { id: string; caseType: string; testcaseId: string; interfaceCaseId: string; stepOrder: number }

/** 页签 4：测试任务 — 套件构建（选用例/排序/fail_fast/绑环境）→ 执行 → 报告 */
export default function TaskManage({ projectId }: { projectId: string }) {
  const navigate = useNavigate();
  const [suites, setSuites] = useState<ApiTaskSuite[]>([]);
  const [activeId, setActiveId] = useState("");
  const [suiteCases, setSuiteCases] = useState<SuiteCaseRow[]>([]);
  const [scenarios, setScenarios] = useState<any[]>([]);
  // FIX-B4 当前在下拉中选中的场景用例 id（未选择时「添加场景用例」按钮禁用）
  const [scenarioId, setScenarioId] = useState("");
  const [envId, setEnvId] = useState("");
  const [environments, setEnvironments] = useState<Array<{ id: string; name: string }>>([]);
  const [running, setRunning] = useState(false);

  const load = async () => {
    const [sRes, scRes, eRes] = await Promise.all([
      autotestService.apiTaskSuites.list({ projectId }),
      autotestService.apiTestcases.list({ projectId }),
      get<{ items: any[] }>("/api/environments?scope=api"),
    ]);
    if (sRes.ok) { setSuites(sRes.data.items); if (!activeId && sRes.data.items[0]) setActiveId(sRes.data.items[0].id); }
    if (scRes.ok) setScenarios(scRes.data.items);
    if (eRes.ok) {
      const envItems = (eRes.data.items || []).map((item: any) => ({ id: String(item.id), name: String(item.name || item.id) }));
      setEnvironments(envItems);
      if (envItems[0]) setEnvId((prev) => prev || envItems[0].id);
    } else {
      toast.error(eRes.error || "加载环境失败");
    }
  };
  const loadSuiteCases = async () => {
    if (!activeId) { setSuiteCases([]); return; }
    const res = await get<{ items: SuiteCaseRow[] }>(`${API.autotest.api.taskSuites}/${activeId}/cases?projectId=${encodeURIComponent(projectId)}`);
    if (res.ok) setSuiteCases(res.data.items);
  };
  useEffect(() => { void load(); }, [projectId]);
  useEffect(() => { void loadSuiteCases(); }, [projectId, activeId]);
  // FIX-B4 场景选择默认值：仅一个场景时自动选中（保持原「直接加第一条」行为）；
  // 多场景需手动选择，切换项目/列表刷新后若原选中项仍在则保留，否则清空
  useEffect(() => {
    setScenarioId((prev) => (prev && scenarios.some((s) => s.id === prev) ? prev : scenarios.length === 1 ? String(scenarios[0].id) : ""));
  }, [scenarios]);

  const createSuite = async () => {
    const name = await promptAction({ title: "新建任务套件", label: "套件名称", placeholder: "输入任务套件名称" });
    if (!name?.trim()) return;
    const res = await autotestService.apiTaskSuites.create({ projectId, name: name.trim(), failFast: false });
    if (!res.ok) { toast.error(res.error || "创建失败"); return; }
    setActiveId(res.data.id); void load();
  };
  const addCase = async () => {
    // FIX-B4 按下拉选中的场景添加（不再恒取 scenarios[0]）；未选择时不动作
    if (!activeId || !scenarioId) return;
    // FIX-B4 防重复：套件用例列表已含该 caseId 时提示并中止（服务端 FIX-B11 也会拦截）
    if (suiteCases.some((row) => row.testcaseId === scenarioId)) { toast.warning("该用例已在套件中"); return; }
    const res = await post(`${API.autotest.api.taskSuites}/${activeId}/cases`, { projectId, caseType: "scenario", caseId: scenarioId });
    if (!res.ok) { toast.error(res.error || "添加失败"); return; }
    void loadSuiteCases();
  };
  const run = async () => {
    if (!activeId) return;
    setRunning(true);
    try {
      // FIX-B5 套件执行耗时可能远超默认 15s：调用处显式传 10 分钟超时，避免前端先超时误报。
      // 注：当前调用是 post(url, body, config)（client.ts 的 config 支持 { timeout }）；
      // 若后续迁移到 autotestService.runTaskSuite，其新增的 options 参数将由另一工程师兼容同样的 { timeout: 600000 }
      const res = await post(`${API.autotest.api.taskSuites}/${activeId}/run`, { projectId, environmentId: envId }, { timeout: 600000 });
      if (!res.ok) { toast.error(res.error || "执行失败"); return; }
      toast.success(`执行完成：${res.data.status}（通过 ${res.data.passed}/${res.data.total}），报告已生成`);
    } finally {
      setRunning(false);
    }
  };
  const removeSuite = async (id: string, name: string) => {
    const res = await autotestService.apiTaskSuites.remove(id, projectId);
    if (!res.ok) { toast.error(res.error || "删除套件失败"); return; }
    toast.success(`套件「${name}」已删除`);
    if (activeId === id) setActiveId("");
    void load();
  };
  const removeSuiteCase = async (rowId: string) => {
    if (!activeId) return;
    const res = await autotestService.removeApiSuiteCase(activeId, rowId, projectId);
    if (!res.ok) { toast.error(res.error || "移除失败"); return; }
    toast.success("已从套件移除");
    void loadSuiteCases();
  };

  const suiteColumns: Column<SuiteCaseRow>[] = [
    { key: "stepOrder", title: "排序", width: "w-16", render: (r) => <span className="text-text-tertiary">{r.stepOrder ?? "—"}</span> },
    { key: "caseType", title: "类型", width: "w-24", render: (r) => <Tag color="blue">{r.caseType}</Tag> },
    { key: "caseId", title: "用例 ID", render: (r) => <span title={r.testcaseId || r.interfaceCaseId} className="block max-w-[220px] truncate font-mono text-accent">{r.testcaseId || r.interfaceCaseId || "-"}</span> },
  ];

  return (
    <div className="h-full flex gap-3">
      <aside className="w-56 shrink-0 rounded-lg border border-border/60 bg-bg-card p-2 flex flex-col">
        <div className="flex items-center justify-between px-1 py-1">
          <span className="text-xs font-semibold">任务套件 ({suites.length})</span>
          <button onClick={() => void createSuite()} className="p-1 text-text-tertiary hover:text-accent" title="新建"><Plus className="w-3.5 h-3.5" /></button>
        </div>
        <div className="flex-1 overflow-auto space-y-0.5">
          {suites.map((s) => (
            <div key={s.id} className={`group flex items-center rounded px-2 py-1.5 cursor-pointer text-xs transition-colors ${activeId === s.id ? "bg-accent/10 text-accent" : "hover:bg-bg-elevated"}`} onClick={() => setActiveId(s.id)}>
              <span className="flex-1 truncate">{s.name}</span>
              {s.failFast && <span className="text-[10px] text-warning mr-0.5">FF</span>}
              <button onClick={(e) => { e.stopPropagation(); navigate(`/task-center?create=1&module=test_suite&suiteId=${s.id}&suiteName=${encodeURIComponent(s.name)}`); }} className="hidden group-hover:block p-0.5 text-text-tertiary hover:text-accent" title="配置定时执行（任务中心）"><Clock className="w-3 h-3" /></button>
              <Popconfirm title={`删除套件「${s.name}」及其用例关联？`} okText="删除" onConfirm={() => void removeSuite(s.id, s.name)}>
                <button className="hidden group-hover:block p-0.5 text-text-tertiary hover:text-danger" title="删除套件"><Trash2 className="w-3 h-3" /></button>
              </Popconfirm>
            </div>
          ))}
        </div>
      </aside>
      <section className="flex-1 min-w-0 flex flex-col gap-3">
        <div className="rounded-lg border border-border/60 bg-bg-card p-3 flex items-end gap-3 flex-wrap shrink-0">
          <Field label="绑定环境" className="min-w-44">
            <Select value={envId} onChange={(e) => setEnvId(e.target.value)}>
              <option value="">（无）</option>
              {environments.map((env) => <option key={env.id} value={env.id}>{env.name}</option>)}
            </Select>
          </Field>
          <Button variant="secondary" onClick={() => void load()} className="!py-2"><RefreshCw className="w-3.5 h-3.5" /></Button>
          <Button onClick={() => void run()} disabled={running || !activeId} className="!py-2 !px-3">
            <Play className="w-3.5 h-3.5" /> {running ? "执行中..." : "执行套件"}
          </Button>
        </div>
        <div className="flex items-center justify-between shrink-0">
          <h3 className="text-xs font-semibold">套件用例 ({suiteCases.length})</h3>
          <div className="flex items-center gap-2">
            {/* FIX-B4 场景下拉：列出全部场景名；未选择时按钮禁用；仅一个场景时自动选中保持原行为 */}
            <Select
              value={scenarioId}
              onChange={(e) => setScenarioId(e.target.value)}
              disabled={!scenarios.length}
              className="!w-52"
              title="选择要加入套件的场景用例"
            >
              <option value="">{scenarios.length ? "请选择场景用例" : "暂无场景用例"}</option>
              {scenarios.map((s) => <option key={s.id} value={s.id}>{s.name || s.id}</option>)}
            </Select>
            <Button variant="secondary" onClick={() => void addCase()} disabled={!activeId || !scenarioId} className="!py-1 !px-2 text-[11px]"><Plus className="w-3 h-3" /> 添加场景用例</Button>
          </div>
        </div>
        <DataTable
          columns={suiteColumns}
          rows={suiteCases}
          pagination
          rowActions={(row) => (
            <Popconfirm title="从套件移除该用例？" okText="移除" onConfirm={() => void removeSuiteCase(row.id)}>
              <TextAction icon={<Trash2 className="w-3.5 h-3.5" />} label="移除" danger onClick={() => {}} />
            </Popconfirm>
          )}
          emptyText={activeId ? "暂无用例，点击「添加场景用例」" : "请先选择或创建套件"}
        />
      </section>
    </div>
  );
}
