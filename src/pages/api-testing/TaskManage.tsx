import { useEffect, useState } from "react";
import { Play, Plus, Trash2, RefreshCw } from "lucide-react";
import { wharttestService } from "@/api/services";
import { post, del, get } from "@/api/client";
import { API } from "@/api/endpoints";
import type { ApiTaskSuite } from "@/types/wharttest";

interface SuiteCaseRow { id: string; caseType: string; testcaseId: string; interfaceCaseId: string; stepOrder: number }

/** 页签 4：测试任务 — 套件构建（选用例/排序/fail_fast/绑环境）→ 执行 → 报告 */
export default function TaskManage({ projectId }: { projectId: string }) {
  const [suites, setSuites] = useState<ApiTaskSuite[]>([]);
  const [activeId, setActiveId] = useState("");
  const [suiteCases, setSuiteCases] = useState<SuiteCaseRow[]>([]);
  const [scenarios, setScenarios] = useState<any[]>([]);
  const [envId, setEnvId] = useState("");
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState("");
  const flash = (t: string) => { setMessage(t); setTimeout(() => setMessage(""), 3000); };

  const load = async () => {
    const [sRes, scRes, eRes] = await Promise.all([
      wharttestService.apiTaskSuites.list({ projectId }),
      wharttestService.apiTestcases.list({ projectId }),
      get<{ items: any[] }>("/api/environments?scope=api"),
    ]);
    if (sRes.ok) { setSuites(sRes.data.items); if (!activeId && sRes.data.items[0]) setActiveId(sRes.data.items[0].id); }
    if (scRes.ok) setScenarios(scRes.data.items);
    if (eRes.ok && eRes.data.items[0]) setEnvId((prev) => prev || eRes.data.items[0].id);
  };
  const loadSuiteCases = async () => {
    if (!activeId) { setSuiteCases([]); return; }
    const res = await get<{ items: SuiteCaseRow[] }>(`${API.wharttest.api.taskSuites}/${activeId}/cases?projectId=${encodeURIComponent(projectId)}`);
    if (res.ok) setSuiteCases(res.data.items);
  };
  useEffect(() => { void load(); }, [projectId]);
  useEffect(() => { void loadSuiteCases(); }, [projectId, activeId]);

  const createSuite = async () => {
    const name = window.prompt("任务套件名称");
    if (!name?.trim()) return;
    const res = await wharttestService.apiTaskSuites.create({ projectId, name: name.trim(), failFast: false });
    if (!res.ok) { flash(res.error || "创建失败"); return; }
    setActiveId(res.data.id); void load();
  };
  const addCase = async () => {
    if (!activeId || !scenarios.length) return;
    const res = await post(`${API.wharttest.api.taskSuites}/${activeId}/cases`, { projectId, caseType: "scenario", caseId: scenarios[0].id });
    if (!res.ok) { flash(res.error || "添加失败"); return; }
    void loadSuiteCases();
  };
  const removeSuiteCase = async (id: string) => {
    // 套件用例暂无独立删除端点；重新创建套件前可跳过。此处用通用方式提示。
    flash("当前版本不支持移除单个套件用例，可在 SP5 迁移阶段补充");
  };
  const run = async () => {
    if (!activeId) return;
    setRunning(true);
    const res = await post(`${API.wharttest.api.taskSuites}/${activeId}/run`, { projectId, environmentId: envId });
    setRunning(false);
    if (!res.ok) { flash(res.error || "执行失败"); return; }
    flash(`执行完成：${res.data.status}（通过 ${res.data.passed}/${res.data.total}），报告已生成`);
  };

  return (
    <div className="h-full flex gap-3">
      {message && <div className="fixed bottom-4 right-4 z-50 px-4 py-2 rounded border border-accent/40 bg-bg-card text-sm shadow-xl">{message}</div>}
      <aside className="w-56 shrink-0 rounded-lg border border-border/60 bg-bg-card p-2 flex flex-col">
        <div className="flex items-center justify-between px-1 py-1">
          <span className="text-xs font-semibold">任务套件 ({suites.length})</span>
          <button onClick={() => void createSuite()} className="p-1 text-text-tertiary hover:text-accent" title="新建"><Plus className="w-3.5 h-3.5" /></button>
        </div>
        <div className="flex-1 overflow-auto">
          {suites.map((s) => (
            <div key={s.id} className={`flex items-center rounded px-2 py-1.5 cursor-pointer text-xs ${activeId === s.id ? "bg-accent/10 text-accent" : "hover:bg-bg-elevated"}`} onClick={() => setActiveId(s.id)}>
              <span className="flex-1 truncate">{s.name}</span>
              {s.failFast && <span className="text-[10px] text-warning">FF</span>}
            </div>
          ))}
        </div>
      </aside>
      <section className="flex-1 min-w-0 flex flex-col gap-3">
        <div className="rounded-lg border border-border/60 bg-bg-card p-3 flex items-center gap-3 flex-wrap shrink-0">
          <label className="text-xs text-text-secondary">绑定环境
            <select value={envId} onChange={(e) => setEnvId(e.target.value)} className="ml-2 bg-bg-elevated border border-border/60 rounded px-2 py-1.5 text-xs outline-none">
              <option value="">（无）</option>
            </select>
          </label>
          <button onClick={() => void load()} className="btn-secondary !py-1.5 !px-2.5"><RefreshCw className="w-3.5 h-3.5" /></button>
          <button onClick={() => void run()} disabled={running || !activeId} className="btn-primary !py-1.5 !px-3 disabled:opacity-50">
            <Play className="w-3.5 h-3.5" /> {running ? "执行中..." : "执行套件"}
          </button>
        </div>
        <div className="flex items-center justify-between shrink-0">
          <h3 className="text-xs font-semibold">套件用例 ({suiteCases.length})</h3>
          <button onClick={() => void addCase()} disabled={!activeId} className="btn-secondary !py-1 !px-2 text-[11px] disabled:opacity-50"><Plus className="w-3 h-3" /> 添加场景用例</button>
        </div>
        <div className="flex-1 min-h-0 overflow-auto space-y-1.5">
          {suiteCases.map((sc, i) => (
            <div key={sc.id} className="rounded border border-border/60 bg-bg-card px-3 py-2 flex items-center gap-3 text-xs">
              <span className="w-5 text-[10px] text-text-tertiary">{i + 1}</span>
              <span className="px-1.5 py-0.5 rounded bg-bg-elevated text-[10px]">{sc.caseType}</span>
              <span className="flex-1 truncate font-mono text-[11px]">{sc.testcaseId || sc.interfaceCaseId}</span>
              <button onClick={() => void removeSuiteCase(sc.id)} className="p-1 text-text-tertiary hover:text-danger"><Trash2 className="w-3 h-3" /></button>
            </div>
          ))}
          {suiteCases.length === 0 && <div className="py-10 text-center text-xs text-text-tertiary">{activeId ? "暂无用例，点击「添加场景用例」" : "请先选择或创建套件"}</div>}
        </div>
      </section>
    </div>
  );
}
