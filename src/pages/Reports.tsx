/**
 * 报告中心 — 四模块聚合报告视图
 * 模块下拉：接口自动化（api_reports）/ UI 自动化（ui_executions）/ APP 自动化（app_executions）/ 性能测试（performance runs）
 * 项目上下文跟随顶部项目切换器（性能测试数据为全局，不区分项目）。
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, ChevronDown, Download, Eye, Loader2, Search, X, FileJson, FileText } from "lucide-react";
import StatusBadge from "@/components/StatusBadge";
import { autotestService, performanceTestsService } from "@/api/services";
import type { PerformanceRun } from "@/api/services";
import { buildReportHtml, downloadText, safeFilename, stamp } from "@/utils/report-export";
import { useProjectStore } from "@/store/projectStore";
import type { ApiReport, UiExecution, UiTestcase, AppExecution, AppTestcase } from "@/types/autotest";

type ModuleKey = "api" | "ui" | "app" | "perf";
const MODULES: Array<{ key: ModuleKey; label: string }> = [
  { key: "api", label: "接口自动化" },
  { key: "ui", label: "UI 自动化" },
  { key: "app", label: "APP 自动化" },
  { key: "perf", label: "性能测试" },
];

function durationText(duration?: number) {
  if (duration == null || Number.isNaN(duration)) return "-";
  if (duration < 1000) return `${duration} ms`;
  return `${(duration / 1000).toFixed(1)} s`;
}

function formatDateTime(value?: string) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("zh-CN", { hour12: false });
}

/** UI 执行状态（对齐 ExecutionsManage） */
const UI_STATUS: Record<number, { text: string; tone: Row["tone"] }> = {
  0: { text: "等待", tone: "gray" }, 1: { text: "运行中", tone: "blue" },
  2: { text: "成功", tone: "green" }, 3: { text: "失败", tone: "red" }, 4: { text: "错误", tone: "red" },
};
const PERF_STATUS: Record<string, { text: string; tone: Row["tone"] }> = {
  pending: { text: "等待", tone: "gray" }, running: { text: "运行中", tone: "blue" },
  success: { text: "成功", tone: "green" }, failed: { text: "失败", tone: "red" }, cancelled: { text: "已取消", tone: "gray" },
};
const APP_STATUS: Record<string, { text: string; tone: Row["tone"] }> = {
  pending: { text: "等待", tone: "gray" }, success: { text: "成功", tone: "green" }, failed: { text: "失败", tone: "red" },
};

/** 统一行模型：四模块各自装配成同一形状，表格只渲染一次 */
interface Row {
  id: string;
  name: string;
  sub: string;
  statusText: string;
  tone: "green" | "red" | "blue" | "gray";
  result: string;
  duration: string;
  time: string;
  onView: () => void;
  onExport?: () => void;
}

interface StepView { name: string; status: string; message: string; duration: number }

/** UI 步骤结果解析（容错：非法 JSON 返回空数组） */
function parseUiSteps(raw: unknown): StepView[] {
  try {
    const arr = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!Array.isArray(arr)) return [];
    return arr.map((s: any) => ({ name: String(s?.name || s?.stepId || ""), status: String(s?.status || ""), message: String(s?.message || ""), duration: Number(s?.duration) || 0 }));
  } catch { return []; }
}

export default function Reports() {
  const projectId = useProjectStore((s) => s.currentProjectId);
  const [module, setModule] = useState<ModuleKey>("api");
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  // 各模块数据
  const [apiItems, setApiItems] = useState<ApiReport[]>([]);
  const [uiItems, setUiItems] = useState<UiExecution[]>([]);
  const [uiCases, setUiCases] = useState<UiTestcase[]>([]);
  const [appItems, setAppItems] = useState<AppExecution[]>([]);
  const [appCases, setAppCases] = useState<AppTestcase[]>([]);
  const [perfItems, setPerfItems] = useState<PerformanceRun[]>([]);

  // 详情弹窗
  const [detailLoading, setDetailLoading] = useState(false);
  const [apiDetail, setApiDetail] = useState<any | null>(null);
  const [apiHtml, setApiHtml] = useState("");
  const [logView, setLogView] = useState<{ title: string; steps: StepView[]; log: string } | null>(null);
  const [perfView, setPerfView] = useState<PerformanceRun | null>(null);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [loadError, setLoadError] = useState(""); // FIX-D2: 列表加载失败信息（区别于「暂无数据」），非空时显示错误横幅+重试
  const [perfTruncated, setPerfTruncated] = useState(false); // FIX-D2: 性能列表超出 200 条时提示截断

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(""); // FIX-D2: 每次加载（含重试）先清空错误
    setPerfTruncated(false);
    try {
      if (module === "api") {
        if (!projectId) { setApiItems([]); return; }
        const res = await autotestService.apiReports.list({ projectId });
        if (res.ok) setApiItems(res.data.items || []);
        else { setApiItems([]); setLoadError(res.error ? `加载失败：${res.error}` : "加载失败，请重试"); } // FIX-D2
      } else if (module === "ui") {
        if (!projectId) { setUiItems([]); setUiCases([]); return; }
        const [e, c] = await Promise.all([
          autotestService.uiExecutions.list({ projectId, light: 1 }), // FIX-D1: 轻量查询只拉标量列，详情/日志按 id 单独拉取
          autotestService.uiTestcases.list({ projectId }),
        ]);
        setUiItems(e.ok ? (e.data.items || []) : []);
        setUiCases(c.ok ? (c.data.items || []) : []);
        const failed = [e, c].find((r) => !r.ok);
        if (failed) setLoadError(failed.error ? `加载失败：${failed.error}` : "加载失败，请重试"); // FIX-D2
      } else if (module === "app") {
        if (!projectId) { setAppItems([]); setAppCases([]); return; }
        const [e, c] = await Promise.all([
          autotestService.appAutomation.executions.list({ projectId }),
          autotestService.appAutomation.testcases.list({ projectId }),
        ]);
        setAppItems(e.ok ? (e.data.items || []) : []);
        setAppCases(c.ok ? (c.data.items || []) : []);
        const failed = [e, c].find((r) => !r.ok);
        if (failed) setLoadError(failed.error ? `加载失败：${failed.error}` : "加载失败，请重试"); // FIX-D2
      } else {
        const res = await performanceTestsService.listRuns({ limit: 200 }); // FIX-D2: limit 100 → 200（后端单页上限即 200）
        if (res.ok) {
          setPerfItems(res.data.items || []);
          const items = res.data.items || [];
          // FIX-D2: 超出 200 条时提示「仅显示最近 200 条」（后端返回 total 为全量计数）
          setPerfTruncated((res.data.total ?? items.length) > items.length || items.length >= 200);
        } else {
          setPerfItems([]);
          setLoadError(res.error ? `加载失败：${res.error}` : "加载失败，请重试"); // FIX-D2
        }
      }
    } finally {
      setLoading(false);
    }
  }, [module, projectId]);

  useEffect(() => { void load(); }, [load]);

  // ── 各模块 → 统一行 ──
  const openApiReport = async (id: string) => {
    setDetailLoading(true);
    const res = await autotestService.apiReports.get(id, projectId);
    setDetailLoading(false);
    if (!res.ok) { setMessage({ type: "error", text: res.error || "加载报告失败" }); return; }
    setApiDetail(res.data);
    setApiHtml(buildReportHtml(res.data));
  };
  const exportApiRow = async (report: ApiReport) => {
    const res = await autotestService.apiReports.get(report.id, projectId);
    if (!res.ok) { setMessage({ type: "error", text: res.error || "导出失败" }); return; }
    downloadText(`report-${safeFilename(String(report.name || ""))}-${stamp()}.html`, buildReportHtml(res.data), "text/html;charset=utf-8");
    setMessage({ type: "success", text: "HTML 报告已导出" });
  };
  const exportApiHtml = () => {
    if (!apiDetail) return;
    downloadText(`report-${safeFilename(String(apiDetail.name || ""))}-${stamp()}.html`, buildReportHtml(apiDetail), "text/html;charset=utf-8");
    setMessage({ type: "success", text: "HTML 报告已导出" });
  };
  const exportApiJson = () => {
    if (!apiDetail) return;
    downloadText(`report-${safeFilename(String(apiDetail.name || ""))}-${stamp()}.json`, JSON.stringify(apiDetail, null, 2), "application/json;charset=utf-8");
    setMessage({ type: "success", text: "JSON 报告已导出" });
  };
  const openPerfRun = async (id: string) => {
    setDetailLoading(true);
    const res = await performanceTestsService.getRun(id);
    setDetailLoading(false);
    if (!res.ok) { setMessage({ type: "error", text: res.error || "加载性能报告失败" }); return; }
    setPerfView(res.data);
  };

  // FIX-D1: UI 执行的步骤结果/日志为重数据，列表（light=1）不含这些列——查看详情时按 id 拉取完整记录
  const openUiExecutionLog = async (id: string, caseName: string) => {
    setDetailLoading(true);
    const res = await autotestService.uiExecutions.get(id, projectId);
    setDetailLoading(false);
    if (!res.ok) { setMessage({ type: "error", text: res.error || "加载执行详情失败" }); return; }
    const detail = res.data;
    setLogView({
      title: `UI 执行日志 · ${caseName}`,
      steps: parseUiSteps(detail.stepResults),
      log: detail.log || "（无日志）",
    });
  };

  const rows = useMemo<Row[]>(() => {
    if (module === "api") {
      return apiItems.map((r) => ({
        id: r.id, name: r.name || r.id, sub: r.id,
        statusText: r.status === "success" ? "成功" : r.status === "failed" ? "失败" : r.status,
        tone: (r.status === "success" ? "green" : r.status === "failed" ? "red" : "blue") as Row["tone"],
        result: `${r.passedCount}/${r.totalCount}${r.failedCount > 0 ? ` · 失败 ${r.failedCount}` : ""}`,
        duration: durationText(r.duration), time: formatDateTime(r.startTime),
        onView: () => void openApiReport(r.id), onExport: () => void exportApiRow(r),
      }));
    }
    if (module === "ui") {
      const caseName = new Map(uiCases.map((c) => [c.id, c.name]));
      return uiItems.map((e) => {
        const st = UI_STATUS[Number(e.status)] || { text: String(e.status), tone: "gray" as const };
        // FIX-D1: light 列表不含 step_results，结果列不再统计步骤数；点「查看」时按 id 拉取完整详情
        const cname = caseName.get(e.testCaseId) || e.testCaseId;
        return {
          id: e.id, name: cname, sub: e.id,
          statusText: st.text, tone: st.tone,
          result: "-",
          duration: durationText(e.duration), time: formatDateTime(e.startTime),
          onView: () => void openUiExecutionLog(e.id, cname),
        };
      });
    }
    if (module === "app") {
      const caseName = new Map(appCases.map((c) => [c.id, c.name]));
      return appItems.map((e) => {
        const st = APP_STATUS[e.status] || { text: e.status, tone: "gray" as const };
        const passed = (e.stepResults || []).filter((s) => s.status === "success").length;
        const cname = caseName.get(e.testcaseId) || e.testcaseId;
        return {
          id: e.id, name: cname, sub: e.id,
          statusText: st.text, tone: st.tone,
          result: (e.stepResults || []).length ? `${passed}/${e.stepResults.length} 步骤` : "-",
          duration: durationText(e.duration), time: formatDateTime(e.startTime),
          onView: () => setLogView({
            title: `APP 执行日志 · ${cname}`,
            steps: (e.stepResults || []).map((s) => ({ name: `#${s.order} ${s.action}`, status: s.status, message: s.message, duration: s.duration })),
            log: e.log || "（无日志）",
          }),
        };
      });
    }
    return perfItems.map((r) => {
      const st = PERF_STATUS[r.status] || { text: r.status, tone: "gray" as const };
      return {
        id: r.id, name: r.scenarioName || r.id, sub: r.scenarioId,
        statusText: st.text, tone: st.tone,
        result: `${r.successfulRequests}/${r.totalRequests} 请求 · RPS ${Number(r.requestsPerSecond || 0).toFixed(1)} · 错误率 ${(100 * Number(r.errorRate || 0)).toFixed(1)}%`,
        duration: durationText(r.duration), time: formatDateTime(r.startedAt),
        onView: () => void openPerfRun(r.id),
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [module, apiItems, uiItems, uiCases, appItems, appCases, perfItems, projectId]);

  const filtered = useMemo(() => rows.filter((r) => {
    const matchesSearch = r.name.toLowerCase().includes(search.toLowerCase()) || r.sub.toLowerCase().includes(search.toLowerCase());
    const toneByFilter: Record<string, Row["tone"]> = { success: "green", failed: "red", running: "blue" };
    return matchesSearch && (statusFilter === "all" || r.tone === toneByFilter[statusFilter]);
  }), [rows, search, statusFilter]);

  const moduleLabel = MODULES.find((m) => m.key === module)?.label || "";

  return (
    <div className="space-y-5 animate-fade-in">
      {message && <div className={`fixed bottom-20 lg:bottom-4 right-4 z-[60] px-4 py-2.5 rounded border shadow-xl text-sm ${message.type === "success" ? "bg-bg-card border-success/40 text-success" : "bg-bg-card border-danger/40 text-danger"}`}>{message.text}</div>}
      <div><h1 className="mb-1 text-xl font-bold">报告中心</h1><p className="text-sm text-text-tertiary">按模块查看自动化测试与性能测试的历史执行结果</p></div>

      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative">
          <select value={module} onChange={(e) => { setModule(e.target.value as ModuleKey); setSearch(""); setStatusFilter("all"); }} className="input w-44 cursor-pointer appearance-none pr-8" aria-label="选择模块">
            {MODULES.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" />
        </div>
        <span className="text-xs text-text-tertiary">
          {module === "perf" ? "性能测试数据为全局，不区分项目" : `跟随顶部项目「${projectId || "未选择"}」上下文`}
          {module === "api" && "；在「接口自动化 → 测试任务」执行套件后生成"}
        </span>
      </div>

      {/* FIX-D2: 列表加载失败横幅（与「暂无数据」区分），提供重试入口 */}
      {!loading && loadError && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">
          <span>{moduleLabel}报告{loadError}</span>
          <button onClick={() => void load()} className="shrink-0 rounded border border-danger/40 px-3 py-1 text-xs font-medium text-danger hover:bg-danger/10">重试</button>
        </div>
      )}

      <div className="flex items-center gap-3">
        <div className="relative min-w-0 flex-1"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" /><input placeholder={`搜索${moduleLabel}报告`} value={search} onChange={(event) => setSearch(event.target.value)} className="input w-full pl-10" /></div>
        <div className="relative"><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="input w-32 cursor-pointer appearance-none pr-8"><option value="all">全部状态</option><option value="success">成功</option><option value="failed">失败</option><option value="running">运行中</option></select><ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" /></div>
      </div>

      <div className="overflow-x-auto border-y border-border/60">
        <table className="w-full min-w-[760px]"><thead><tr className="border-b border-border/60 bg-bg-elevated/50"><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">名称</th><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">状态</th><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">结果</th><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">耗时</th><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">执行时间</th><th className="px-4 py-3 text-right text-xs font-medium text-text-tertiary">操作</th></tr></thead>
          <tbody>{filtered.map((row) => (
            <tr key={row.id} className="border-b border-border/30 hover:bg-bg-elevated/30">
              <td className="px-4 py-3"><div className="text-sm font-medium">{row.name}</div><div className="text-[11px] text-text-tertiary">{row.sub}</div></td>
              <td className="px-4 py-3"><span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${row.tone === "green" ? "bg-success/10 text-success" : row.tone === "red" ? "bg-danger/10 text-danger" : row.tone === "blue" ? "bg-accent/10 text-accent" : "bg-bg-elevated text-text-tertiary"}`}>{row.statusText}</span></td>
              <td className="px-4 py-3 text-sm text-text-secondary">{row.result}</td>
              <td className="px-4 py-3 text-sm text-text-secondary">{row.duration}</td>
              <td className="px-4 py-3 text-sm text-text-secondary">{row.time}</td>
              <td className="px-4 py-3 text-right"><div className="flex items-center justify-end gap-1">
                <button onClick={row.onView} className="inline-flex h-8 w-8 items-center justify-center rounded text-text-secondary hover:bg-accent/15 hover:text-accent" title="查看报告"><Eye className="h-4 w-4" /></button>
                {row.onExport && <button onClick={row.onExport} className="inline-flex h-8 w-8 items-center justify-center rounded text-text-secondary hover:bg-accent/15 hover:text-accent" title="导出 HTML 报告"><Download className="h-4 w-4" /></button>}
              </div></td>
            </tr>
          ))}</tbody>
        </table>
        {loading && <div className="py-8 text-center text-sm text-text-tertiary"><Loader2 className="mr-2 inline h-4 w-4 animate-spin" />加载中...</div>}
        {!loading && !loadError && filtered.length === 0 && <div className="py-12 text-center text-sm text-text-tertiary">{projectId || module === "perf" ? `暂无${moduleLabel}报告` : "请先在顶部选择项目"}</div>}
      </div>

      <div className="flex items-center gap-3 text-sm text-text-tertiary">
        <span>共 {filtered.length} 条记录</span>
        {/* FIX-D2: 性能模块超出 200 条时提示截断 */}
        {module === "perf" && perfTruncated && <span className="rounded bg-warning/10 px-2 py-0.5 text-xs text-warning">仅显示最近 200 条</span>}
      </div>
      {detailLoading && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"><Loader2 className="h-7 w-7 animate-spin text-accent" /></div>}

      {/* 接口自动化：HTML 报告弹窗 */}
      {apiHtml && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label="接口自动化报告详情">
          <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-border bg-bg-card shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-border/60 px-4 py-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2"><h2 className="truncate text-sm font-semibold">{apiDetail?.name}</h2><StatusBadge status={apiDetail?.status || "failed"} size="sm" /></div>
                <p className="mt-1 text-[11px] text-text-tertiary">通过 {apiDetail?.passedCount ?? 0}/{apiDetail?.totalCount ?? 0} · {durationText(apiDetail?.duration)}</p>
              </div>
              <div className="flex shrink-0 gap-1">
                <button onClick={exportApiHtml} className="flex h-8 w-8 items-center justify-center rounded text-text-secondary hover:bg-bg-elevated" title="导出 HTML 报告"><Download className="h-4 w-4" /></button>
                <button onClick={exportApiJson} className="flex h-8 w-8 items-center justify-center rounded text-text-secondary hover:bg-bg-elevated" title="导出 JSON"><FileJson className="h-4 w-4" /></button>
                <button onClick={() => { setApiHtml(""); setApiDetail(null); }} className="flex h-8 w-8 items-center justify-center rounded text-text-secondary hover:bg-bg-elevated" title="关闭"><X className="h-4 w-4" /></button>
              </div>
            </div>
            {/* FIX-D3: iframe 加 sandbox=""——报告 HTML 来自接口数据，禁用脚本执行，防注入扩散 */}
            <iframe title="接口自动化报告内容" srcDoc={apiHtml} sandbox="" className="min-h-0 w-full flex-1 bg-white" />
          </div>
        </div>
      )}

      {/* UI / APP：日志弹窗 */}
      {logView && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label="执行日志详情">
          <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-border bg-bg-card shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-border/60 px-4 py-3">
              <div className="flex items-center gap-2 min-w-0"><FileText className="h-4 w-4 shrink-0 text-accent" /><h2 className="truncate text-sm font-semibold">{logView.title}</h2></div>
              <button onClick={() => setLogView(null)} className="flex h-8 w-8 shrink-0 items-center justify-center rounded text-text-secondary hover:bg-bg-elevated" title="关闭"><X className="h-4 w-4" /></button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto p-4 space-y-3">
              {logView.steps.length > 0 && (
                <div>
                  <div className="mb-1.5 text-xs font-semibold text-text-secondary">步骤结果</div>
                  <table className="w-full text-xs"><thead><tr className="border-b border-border/50 text-text-tertiary"><th className="py-1.5 text-left font-medium">步骤</th><th className="py-1.5 text-left font-medium">状态</th><th className="py-1.5 text-left font-medium">消息</th><th className="py-1.5 text-right font-medium">耗时</th></tr></thead>
                    <tbody>{logView.steps.map((s, i) => <tr key={i} className="border-b border-border/30"><td className="py-1.5 pr-3 text-text">{s.name || `#${i + 1}`}</td><td className={`py-1.5 pr-3 ${s.status === "success" ? "text-success" : s.status === "skipped" ? "text-text-tertiary" : "text-danger"}`}>{s.status || "-"}</td><td className="py-1.5 pr-3 text-text-secondary">{s.message || "-"}</td><td className="py-1.5 text-right text-text-tertiary">{durationText(s.duration)}</td></tr>)}</tbody>
                  </table>
                </div>
              )}
              <div>
                <div className="mb-1.5 text-xs font-semibold text-text-secondary">日志</div>
                <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-bg p-3 font-mono text-[11px] text-text-secondary">{logView.log}</pre>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 性能测试：统计详情弹窗 */}
      {perfView && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label="性能测试报告详情">
          <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-border bg-bg-card shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-border/60 px-4 py-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2"><h2 className="truncate text-sm font-semibold">{perfView.scenarioName}</h2><StatusBadge status={perfView.status} size="sm" /></div>
                <p className="mt-1 text-[11px] text-text-tertiary">{formatDateTime(perfView.startedAt)} · {durationText(perfView.duration)}</p>
              </div>
              <button onClick={() => setPerfView(null)} className="flex h-8 w-8 shrink-0 items-center justify-center rounded text-text-secondary hover:bg-bg-elevated" title="关闭"><X className="h-4 w-4" /></button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto p-4 space-y-4">
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
                {[["总请求", perfView.totalRequests], ["成功", perfView.successfulRequests], ["失败", perfView.failedRequests],
                  ["RPS", Number(perfView.requestsPerSecond || 0).toFixed(1)], ["平均RT(ms)", Math.round(perfView.avgResponseTime || 0)], ["P95(ms)", Math.round(perfView.p95ResponseTime || 0)],
                  ["错误率", `${(100 * Number(perfView.errorRate || 0)).toFixed(1)}%`], ["P50(ms)", Math.round(perfView.p50ResponseTime || 0)], ["P90(ms)", Math.round(perfView.p90ResponseTime || 0)],
                  ["P99(ms)", Math.round(perfView.p99ResponseTime || 0)], ["接收(MB)", (Number(perfView.bytesReceived || 0) / 1048576).toFixed(1)], ["发送(MB)", (Number(perfView.bytesSent || 0) / 1048576).toFixed(1)],
                ].map(([label, value]) => (
                  <div key={String(label)} className="rounded-lg border border-border/60 bg-bg-elevated/40 p-2.5"><div className="text-[10px] text-text-tertiary">{label}</div><div className="mt-0.5 text-sm font-semibold text-text">{String(value)}</div></div>
                ))}
              </div>
              {(perfView.slaResults || []).length > 0 && (
                <div>
                  <div className="mb-1.5 text-xs font-semibold text-text-secondary">SLA 结果</div>
                  <table className="w-full text-xs"><thead><tr className="border-b border-border/50 text-text-tertiary"><th className="py-1.5 text-left font-medium">指标</th><th className="py-1.5 text-left font-medium">条件</th><th className="py-1.5 text-left font-medium">实际</th><th className="py-1.5 text-right font-medium">结果</th></tr></thead>
                    <tbody>{perfView.slaResults.map((s) => <tr key={s.id} className="border-b border-border/30"><td className="py-1.5 pr-3 text-text">{s.name}</td><td className="py-1.5 pr-3 font-mono text-text-secondary">{s.operator} {s.target} {s.unit}</td><td className="py-1.5 pr-3 font-mono text-text-secondary">{s.actual}</td><td className={`py-1.5 text-right font-medium ${s.passed ? "text-success" : "text-danger"}`}>{s.passed ? "通过" : "未达标"}</td></tr>)}</tbody>
                  </table>
                </div>
              )}
              {(perfView.errors || []).length > 0 && (
                <div>
                  <div className="mb-1.5 text-xs font-semibold text-text-secondary">错误聚合</div>
                  <div className="space-y-1">{perfView.errors.map((e, i) => <div key={i} className="rounded border border-border/60 bg-bg-elevated/40 px-2.5 py-1.5 text-[11px] text-text-secondary"><span className="mr-2 rounded bg-danger/10 px-1.5 py-0.5 font-medium text-danger">×{e.count}</span>{e.message}</div>)}</div>
                </div>
              )}
              {!(perfView.slaResults || []).length && !(perfView.errors || []).length && <div className="text-xs text-text-tertiary">该次执行没有 SLA 结果与错误记录。</div>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
