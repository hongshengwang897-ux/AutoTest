import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Activity, Braces, ChevronDown, Clock, Download, Eye, FileText, Loader2, Search, X, FileJson, FileSpreadsheet } from "lucide-react";
import { jsPDF } from "jspdf";
import * as XLSX from "xlsx";
import StatusBadge from "@/components/StatusBadge";
import { apiTestsService, autotestService, executionsService, projectsService } from "@/api/services";
import { buildReportHtml, downloadText, safeFilename, stamp } from "@/utils/report-export";
import { useProjectStore } from "@/store/projectStore";
import type { ApiCollectionRun, ExecutionItem } from "@/api/services";
import type { ApiReport } from "@/types/autotest";

function durationText(duration?: number) {
  if (!duration) return "-";
  if (duration < 1000) return `${duration} ms`;
  return `${(duration / 1000).toFixed(1)} s`;
}

function formatDateTime(value?: string) {
  // startedAt 为空或非法时显示 "—"，避免 "Invalid Date"
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("zh-CN", { hour12: false });
}

export default function Reports() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [platformItems, setPlatformItems] = useState<ExecutionItem[]>([]);
  const [apiItems, setApiItems] = useState<ApiCollectionRun[]>([]);
  const [selectedRun, setSelectedRun] = useState<ApiCollectionRun | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [pdfExporting, setPdfExporting] = useState(false);
  const [allureExporting, setAllureExporting] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const activeTab = searchParams.get("tab") === "api" ? "api" : searchParams.get("tab") === "autotest" ? "autotest" : "platform";

  // ── 自动化测试报告（AutoTest，按项目隔离） ──
  const [autoItems, setAutoItems] = useState<ApiReport[]>([]);
  const [autoProjects, setAutoProjects] = useState<Array<{ id: string; name: string }>>([]);
  const [autoProjectId, setAutoProjectId] = useState("");
  const [autoLoading, setAutoLoading] = useState(false);
  const [autoDetail, setAutoDetail] = useState<any | null>(null);
  const [autoHtml, setAutoHtml] = useState("");

  const loadApiReports = useCallback(async () => {
    const result = await apiTestsService.listCollectionRuns({ limit: 100 });
    if (result.ok) setApiItems(result.data.items);
  }, []);

  const load = useCallback(async () => {
    const [platformResult] = await Promise.all([executionsService.list({ limit: 100 }), loadApiReports()]);
    if (platformResult.ok) setPlatformItems(platformResult.data.items);
    setLoading(false);
  }, [loadApiReports]);

  useEffect(() => { void load(); }, [load]);

  // 自动化测试报告：项目列表（默认取最近使用的项目）+ 按项目加载
  useEffect(() => {
    void (async () => {
      const res = await projectsService.list();
      if (!res.ok) return;
      const items = res.data.items || [];
      setAutoProjects(items.map((p) => ({ id: p.id, name: p.name })));
      const preferred = useProjectStore.getState().currentProjectId;
      setAutoProjectId(items.some((p) => p.id === preferred) ? preferred : items[0]?.id || "");
    })();
  }, []);

  const loadAutoReports = useCallback(async () => {
    if (!autoProjectId) { setAutoItems([]); return; }
    setAutoLoading(true);
    const res = await autotestService.apiReports.list({ projectId: autoProjectId });
    setAutoItems(res.ok ? (res.data.items || []) : []);
    setAutoLoading(false);
  }, [autoProjectId]);

  useEffect(() => { if (activeTab === "autotest") void loadAutoReports(); }, [activeTab, loadAutoReports]);

  // 存在执行中的集合时每 3 秒轮询刷新，无活跃集合时不轮询
  const hasActiveApiRun = apiItems.some((item) => item.status === "running");
  const fetchingRef = useRef(false);
  const loadApiRef = useRef(loadApiReports);
  loadApiRef.current = loadApiReports;
  useEffect(() => {
    if (!hasActiveApiRun) return;
    const timer = window.setInterval(() => {
      if (fetchingRef.current) return; // in-flight 守卫：上次请求未完成则跳过本轮
      fetchingRef.current = true;
      void loadApiRef.current().finally(() => { fetchingRef.current = false; });
    }, 3000);
    return () => window.clearInterval(timer);
  }, [hasActiveApiRun]);

  const filteredPlatform = useMemo(() => platformItems.filter((item) => {
    const matchesSearch = (item.caseName || "").toLowerCase().includes(search.toLowerCase());
    return matchesSearch && (statusFilter === "all" || item.status === statusFilter);
  }), [platformItems, search, statusFilter]);

  const filteredApi = useMemo(() => apiItems.filter((item) => {
    const keyword = search.toLowerCase();
    const matchesSearch = item.collectionPath.toLowerCase().includes(keyword) || item.collectionName.toLowerCase().includes(keyword);
    return matchesSearch && (statusFilter === "all" || item.status === statusFilter);
  }), [apiItems, search, statusFilter]);

  const filteredAuto = useMemo(() => autoItems.filter((item) => {
    const matchesSearch = (item.name || "").toLowerCase().includes(search.toLowerCase());
    return matchesSearch && (statusFilter === "all" || item.status === statusFilter);
  }), [autoItems, search, statusFilter]);

  const switchTab = (tab: "platform" | "api" | "autotest") => {
    setSearchParams(tab === "platform" ? {} : { tab });
    setStatusFilter("all");
    setSearch("");
  };

  const openApiReport = async (id: string) => {
    setDetailLoading(true);
    const result = await apiTestsService.getCollectionRun(id);
    setDetailLoading(false);
    if (result.ok) setSelectedRun(result.data);
  };

  const openAutoReport = async (id: string) => {
    setDetailLoading(true);
    const res = await autotestService.apiReports.get(id, autoProjectId);
    setDetailLoading(false);
    if (!res.ok) { setMessage({ type: "error", text: res.error || "加载报告失败" }); return; }
    setAutoDetail(res.data);
    setAutoHtml(buildReportHtml(res.data));
  };
  const exportAutoRow = async (report: ApiReport) => {
    const res = await autotestService.apiReports.get(report.id, autoProjectId);
    if (!res.ok) { setMessage({ type: "error", text: res.error || "导出失败" }); return; }
    downloadText(`report-${safeFilename(String(report.name || ""))}-${stamp()}.html`, buildReportHtml(res.data), "text/html;charset=utf-8");
    setMessage({ type: "success", text: "HTML 报告已导出" });
  };
  const exportAutoHtml = () => {
    if (!autoDetail) return;
    downloadText(`report-${safeFilename(String(autoDetail.name || ""))}-${stamp()}.html`, buildReportHtml(autoDetail), "text/html;charset=utf-8");
    setMessage({ type: "success", text: "HTML 报告已导出" });
  };
  const exportAutoJson = () => {
    if (!autoDetail) return;
    downloadText(`report-${safeFilename(String(autoDetail.name || ""))}-${stamp()}.json`, JSON.stringify(autoDetail, null, 2), "application/json;charset=utf-8");
    setMessage({ type: "success", text: "JSON 报告已导出" });
  };

  const downloadApiReport = (run: ApiCollectionRun) => {
    if (pdfExporting) return;
    setPdfExporting(true);
    try {
      // 用 jsPDF 原生文本 API 逐行绘制表格，按行高换页，避免截图分页把表格行从中间切断
      const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
      const pageW = pdf.internal.pageSize.getWidth();   // 297
      const pageH = pdf.internal.pageSize.getHeight();  // 210
      const margin = 10;
      const contentW = pageW - margin * 2;
      const colWidths = [10, 16, 44, 92, 16, 16, 16, 18, 59];
      const sum = colWidths.reduce((a, b) => a + b, 0);
      // 按可用宽度等比缩放列宽
      const scale = contentW / sum;
      const widths = colWidths.map((w) => w * scale);
      const rowH = 7;
      const headerH = 9;
      const colX: number[] = [];
      let x = margin;
      for (const w of widths) { colX.push(x); x += w; }
      // 自维护 y 游标（不依赖 getY/setY，Node 与浏览器行为一致）
      let cursorY = 28;

      const drawHeader = () => {
        pdf.setFillColor(232, 238, 246);
        pdf.rect(margin, cursorY, contentW, headerH, "F");
        pdf.setFontSize(8);
        pdf.setTextColor(60, 60, 60);
        const header = ["序号", "方法", "接口", "URL", "HTTP", "断言", "状态", "耗时(ms)", "错误信息"];
        header.forEach((text, i) => {
          pdf.text(text, colX[i] + 1.5, cursorY + 5.5, { maxWidth: widths[i] - 2 });
        });
        cursorY += headerH;
      };

      const truncate = (text: string, width: number): string => {
        const max = Math.max(1, Math.floor(width / 1.2));
        return text.length > max ? `${text.slice(0, max - 1)}…` : text;
      };

      const drawRow = (item: ApiCollectionRun["items"][number], index: number) => {
        const cells = [
          String(index + 1),
          item.method || "",
          truncate(item.caseName || "", widths[2]),
          truncate(item.url || "", widths[3]),
          item.statusCode != null ? String(item.statusCode) : "",
          `${item.assertionPassed}/${item.assertionTotal}`,
          item.status === "success" ? "通过" : item.status === "failed" ? "失败" : item.status,
          String(item.duration ?? ""),
          truncate(item.errorMessage || (item.status === "failed" ? `断言失败（HTTP ${item.statusCode ?? "-"}）` : ""), widths[8]),
        ];
        // 行高按错误信息换行数自适应，避免文字溢出
        const errLines = Math.ceil((item.errorMessage?.length || 0) / Math.max(1, Math.floor(widths[8] / 1.2)));
        const lineCount = Math.max(1, Math.min(errLines, 2));
        const h = rowH * lineCount;
        if (cursorY + h > pageH - margin) {
          pdf.addPage();
          cursorY = margin;
          drawHeader();
        }
        const y = cursorY;
        pdf.setFillColor(255, 255, 255);
        pdf.rect(margin, y, contentW, h, "F");
        pdf.setDrawColor(235, 235, 235);
        pdf.rect(margin, y, contentW, h, "S");
        pdf.setFontSize(7.5);
        pdf.setTextColor(30, 30, 30);
        cells.forEach((text, i) => {
          pdf.text(text, colX[i] + 1.5, y + 4.5, { maxWidth: widths[i] - 2 });
        });
        cursorY = y + h;
      };

      // 报告标题
      pdf.setFontSize(13);
      pdf.setTextColor(20, 20, 20);
      pdf.text(`${run.collectionName || run.collectionPath}`, margin, 18);
      pdf.setFontSize(8);
      pdf.setTextColor(120, 120, 120);
      const trigger = run.triggerType === "schedule" ? "定时任务" : "手动执行";
      const timeText = run.startedAt ? new Date(run.startedAt).toLocaleString("zh-CN", { hour12: false }) : "";
      pdf.text(`${trigger} · ${timeText} · 通过 ${run.passed}/${run.total} · 失败 ${run.failed}`, margin, 24);
      drawHeader();

      run.items.forEach((item, index) => drawRow(item, index));
      pdf.save(`${run.collectionName || run.collectionPath}-${run.id}.pdf`);
    } finally {
      setPdfExporting(false);
    }
  };

  const downloadAllureReport = async (run: ApiCollectionRun) => {
    if (allureExporting) return;
    setAllureExporting(true);
    try {
      const result = await apiTestsService.downloadCollectionRunAllure(run.id);
      if (!result.ok || !result.blob) {
        setMessage({ type: "error", text: result.error || "Allure 报告导出失败" });
        return;
      }
      const url = URL.createObjectURL(result.blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = result.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } finally {
      setAllureExporting(false);
    }
  };

  const downloadExcelReport = (run: ApiCollectionRun) => {
    // 接口明细导出为 xlsx：序号/方法/接口/URL/HTTP/断言/状态/耗时/错误
    // 历史数据的 items 可能未落 errorMessage（旧执行），失败项回退为通用断言失败提示
    const rows = run.items.map((item, index) => {
      const error = item.errorMessage
        || (item.status === "failed" ? `断言失败（HTTP ${item.statusCode ?? "-"}）` : "");
      return {
        "序号": index + 1,
        "方法": item.method,
        "接口": item.caseName,
        "URL": item.url,
        "HTTP": item.statusCode ?? "",
        "断言": `${item.assertionPassed}/${item.assertionTotal}`,
        "状态": item.status === "success" ? "通过" : item.status === "failed" ? "失败" : item.status,
        "耗时(ms)": item.duration,
        "错误信息": error,
      };
    });
    const header = ["序号", "方法", "接口", "URL", "HTTP", "断言", "状态", "耗时(ms)", "错误信息"];
    const worksheet = XLSX.utils.json_to_sheet(rows, { header });
    worksheet["!cols"] = [
      { wch: 6 }, { wch: 8 }, { wch: 24 }, { wch: 60 }, { wch: 8 }, { wch: 8 }, { wch: 8 }, { wch: 10 }, { wch: 40 },
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "接口明细");
    // 摘要页：整体统计
    const summary = [
      ["接口集合", run.collectionName],
      ["路径", run.collectionPath],
      ["触发方式", run.triggerType === "schedule" ? "定时任务" : "手动执行"],
      ["接口总数", run.total],
      ["通过", run.passed],
      ["失败", run.failed],
      ["耗时(ms)", run.duration],
      ["开始时间", run.startedAt ? new Date(run.startedAt).toLocaleString("zh-CN", { hour12: false }) : ""],
    ];
    const summarySheet = XLSX.utils.aoa_to_sheet(summary);
    summarySheet["!cols"] = [{ wch: 14 }, { wch: 50 }];
    XLSX.utils.book_append_sheet(workbook, summarySheet, "摘要");
    const base = run.collectionName || run.collectionPath || "collection";
    XLSX.writeFile(workbook, `${base}-${run.id}.xlsx`);
  };

  if (loading) return <div className="flex h-64 items-center justify-center text-text-tertiary"><Loader2 className="mr-2 h-5 w-5 animate-spin" />加载中...</div>;

  return (
    <div className="space-y-5 animate-fade-in">
      {message && <div className={`fixed bottom-20 lg:bottom-4 right-4 z-[60] px-4 py-2.5 rounded border shadow-xl text-sm ${message.type === "success" ? "bg-bg-card border-success/40 text-success" : "bg-bg-card border-danger/40 text-danger"}`}>{message.text}</div>}
      <div><h1 className="mb-1 text-xl font-bold">报告中心</h1><p className="text-sm text-text-tertiary">查看平台用例、接口集合与自动化测试的历史执行结果</p></div>

      <div className="flex border-b border-border/60">
        <button onClick={() => switchTab("platform")} className={`flex h-10 items-center gap-2 border-b-2 px-4 text-sm ${activeTab === "platform" ? "border-accent text-accent" : "border-transparent text-text-tertiary"}`}><FileText className="h-4 w-4" />平台用例报告</button>
        <button onClick={() => switchTab("api")} className={`flex h-10 items-center gap-2 border-b-2 px-4 text-sm ${activeTab === "api" ? "border-accent text-accent" : "border-transparent text-text-tertiary"}`}><Braces className="h-4 w-4" />接口集合报告</button>
        <button onClick={() => switchTab("autotest")} className={`flex h-10 items-center gap-2 border-b-2 px-4 text-sm ${activeTab === "autotest" ? "border-accent text-accent" : "border-transparent text-text-tertiary"}`}><Activity className="h-4 w-4" />自动化测试报告</button>
      </div>

      <div className="flex items-center gap-3">
        <div className="relative min-w-0 flex-1"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" /><input placeholder={activeTab === "api" ? "搜索集合报告" : activeTab === "autotest" ? "搜索自动化测试报告" : "搜索用例报告"} value={search} onChange={(event) => setSearch(event.target.value)} className="input w-full pl-10" /></div>
        <div className="relative"><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="input w-32 cursor-pointer appearance-none pr-8"><option value="all">全部状态</option><option value="success">成功</option><option value="failed">失败</option><option value="running">执行中</option></select><ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" /></div>
      </div>

      {activeTab === "platform" ? (
        <div className="overflow-x-auto border-y border-border/60">
          <table className="w-full min-w-[760px]"><thead><tr className="border-b border-border/60 bg-bg-elevated/50"><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">用例</th><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">状态</th><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">步骤</th><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">耗时</th><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">执行时间</th><th className="px-4 py-3 text-right text-xs font-medium text-text-tertiary">操作</th></tr></thead>
            <tbody>{filteredPlatform.map((execution) => <tr key={execution.id} className="border-b border-border/30 hover:bg-bg-elevated/30"><td className="px-4 py-3"><div className="text-sm font-medium">{execution.caseName}</div><div className="text-[11px] text-text-tertiary">{execution.id}</div></td><td className="px-4 py-3"><StatusBadge status={execution.status} size="sm" /></td><td className="px-4 py-3 text-sm text-text-secondary">{Array.isArray(execution.steps) ? `${execution.steps.filter((step) => step.status === "pass").length}/${execution.steps.length}` : "-"}</td><td className="px-4 py-3 text-sm text-text-secondary">{durationText(execution.duration)}</td><td className="px-4 py-3 text-sm text-text-secondary">{execution.startTime ? new Date(execution.startTime).toLocaleString("zh-CN", { hour12: false }) : "-"}</td><td className="px-4 py-3 text-right"><Link to={`/reports/${execution.id}`} className="inline-flex h-8 w-8 items-center justify-center rounded text-text-secondary hover:bg-accent/15 hover:text-accent" title="查看报告"><Eye className="h-4 w-4" /></Link></td></tr>)}</tbody>
          </table>
          {filteredPlatform.length === 0 && <div className="py-12 text-center text-sm text-text-tertiary">暂无平台用例报告</div>}
        </div>
      ) : activeTab === "api" ? (
        <div className="overflow-x-auto border-y border-border/60">
          <table className="w-full min-w-[820px]"><thead><tr className="border-b border-border/60 bg-bg-elevated/50"><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">接口集合</th><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">状态</th><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">结果</th><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">触发方式</th><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">耗时</th><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">执行时间</th><th className="px-4 py-3 text-right text-xs font-medium text-text-tertiary">操作</th></tr></thead>
            <tbody>{filteredApi.map((run) => <tr key={run.id} className="border-b border-border/30 hover:bg-bg-elevated/30"><td className="px-4 py-3"><div className="text-sm font-medium">{run.collectionName}</div><div className="text-[11px] text-text-tertiary">{run.collectionPath}</div></td><td className="px-4 py-3"><StatusBadge status={run.status} size="sm" /></td><td className="px-4 py-3"><span className="text-sm text-success">{run.passed}</span><span className="text-sm text-text-tertiary"> / {run.total}</span>{run.failed > 0 && <span className="ml-2 text-xs text-danger">失败 {run.failed}</span>}</td><td className="px-4 py-3 text-sm text-text-secondary">{run.triggerType === "schedule" ? "定时任务" : "手动执行"}</td><td className="px-4 py-3 text-sm text-text-secondary">{run.status === "running" ? "执行中" : durationText(run.duration)}</td><td className="px-4 py-3 text-sm text-text-secondary">{formatDateTime(run.startedAt)}</td><td className="px-4 py-3 text-right"><button onClick={() => void openApiReport(run.id)} className="inline-flex h-8 w-8 items-center justify-center rounded text-text-secondary hover:bg-accent/15 hover:text-accent" title="查看集合报告"><Eye className="h-4 w-4" /></button></td></tr>)}</tbody>
          </table>
          {filteredApi.length === 0 && <div className="py-12 text-center text-sm text-text-tertiary">暂无接口集合报告</div>}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="relative">
              <select value={autoProjectId} onChange={(event) => setAutoProjectId(event.target.value)} className="input w-48 cursor-pointer appearance-none pr-8" aria-label="选择项目">
                <option value="">请选择项目</option>
                {autoProjects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" />
            </div>
            <span className="text-xs text-text-tertiary">自动化测试报告按项目隔离；在「接口自动化 → 测试任务」执行套件后生成</span>
          </div>
          <div className="overflow-x-auto border-y border-border/60">
            <table className="w-full min-w-[720px]"><thead><tr className="border-b border-border/60 bg-bg-elevated/50"><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">报告名称</th><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">状态</th><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">结果</th><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">耗时</th><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">执行时间</th><th className="px-4 py-3 text-right text-xs font-medium text-text-tertiary">操作</th></tr></thead>
              <tbody>{filteredAuto.map((report) => <tr key={report.id} className="border-b border-border/30 hover:bg-bg-elevated/30"><td className="px-4 py-3"><div className="text-sm font-medium">{report.name}</div><div className="text-[11px] text-text-tertiary">{report.id}</div></td><td className="px-4 py-3"><StatusBadge status={report.status} size="sm" /></td><td className="px-4 py-3"><span className="text-sm text-success">{report.passedCount}</span><span className="text-sm text-text-tertiary"> / {report.totalCount}</span>{report.failedCount > 0 && <span className="ml-2 text-xs text-danger">失败 {report.failedCount}</span>}</td><td className="px-4 py-3 text-sm text-text-secondary">{durationText(report.duration)}</td><td className="px-4 py-3 text-sm text-text-secondary">{formatDateTime(report.startTime)}</td><td className="px-4 py-3 text-right"><div className="flex items-center justify-end gap-1"><button onClick={() => void openAutoReport(report.id)} className="inline-flex h-8 w-8 items-center justify-center rounded text-text-secondary hover:bg-accent/15 hover:text-accent" title="查看报告"><Eye className="h-4 w-4" /></button><button onClick={() => void exportAutoRow(report)} className="inline-flex h-8 w-8 items-center justify-center rounded text-text-secondary hover:bg-accent/15 hover:text-accent" title="导出 HTML 报告"><Download className="h-4 w-4" /></button></div></td></tr>)}</tbody>
            </table>
            {autoLoading && <div className="py-8 text-center text-sm text-text-tertiary"><Loader2 className="mr-2 inline h-4 w-4 animate-spin" />加载中...</div>}
            {!autoLoading && filteredAuto.length === 0 && <div className="py-12 text-center text-sm text-text-tertiary">{autoProjectId ? "该项目暂无自动化测试报告" : "请先选择项目"}</div>}
          </div>
        </div>
      )}

      <div className="text-sm text-text-tertiary">共 {activeTab === "platform" ? filteredPlatform.length : activeTab === "api" ? filteredApi.length : filteredAuto.length} 条记录</div>
      {detailLoading && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"><Loader2 className="h-7 w-7 animate-spin text-accent" /></div>}

      {selectedRun && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label="接口集合报告详情">
          <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-border bg-bg-card shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-border/60 px-4 py-3"><div><div className="mb-1 flex items-center gap-2"><h2 className="text-sm font-semibold">{selectedRun.collectionPath}</h2><StatusBadge status={selectedRun.status} size="sm" /></div><p className="text-[11px] text-text-tertiary">{formatDateTime(selectedRun.startedAt)} · {selectedRun.triggerType === "schedule" ? "定时任务" : "手动执行"} · {durationText(selectedRun.duration)}</p></div><div className="flex gap-1"><button onClick={() => downloadExcelReport(selectedRun)} className="flex h-8 w-8 items-center justify-center rounded text-text-secondary hover:bg-bg-elevated" title="导出 Excel"><FileSpreadsheet className="h-4 w-4" /></button><button onClick={() => void downloadAllureReport(selectedRun)} disabled={allureExporting} className="flex h-8 w-8 items-center justify-center rounded text-text-secondary hover:bg-bg-elevated disabled:opacity-40" title="导出 Allure 报告">{allureExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileJson className="h-4 w-4" />}</button><button onClick={() => void downloadApiReport(selectedRun)} disabled={pdfExporting} className="flex h-8 w-8 items-center justify-center rounded text-text-secondary hover:bg-bg-elevated disabled:opacity-40" title="导出 PDF 报告">{pdfExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}</button><button onClick={() => setSelectedRun(null)} className="flex h-8 w-8 items-center justify-center rounded text-text-secondary hover:bg-bg-elevated" title="关闭"><X className="h-4 w-4" /></button></div></div>
            <div className="grid grid-cols-3 border-b border-border/50"><div className="px-4 py-3"><div className="text-[11px] text-text-tertiary">接口总数</div><div className="mt-1 text-lg font-semibold">{selectedRun.total}</div></div><div className="border-l border-border/40 px-4 py-3"><div className="text-[11px] text-text-tertiary">通过</div><div className="mt-1 text-lg font-semibold text-success">{selectedRun.passed}</div></div><div className="border-l border-border/40 px-4 py-3"><div className="text-[11px] text-text-tertiary">失败</div><div className="mt-1 text-lg font-semibold text-danger">{selectedRun.failed}</div></div></div>
            <div className="min-h-0 flex-1 overflow-auto"><div className="min-w-[780px]"><div className="grid grid-cols-[48px_90px_minmax(180px,1fr)_90px_100px_100px] border-b border-border/50 bg-bg-elevated/40 text-[11px] text-text-tertiary"><span className="px-3 py-2">序号</span><span className="px-3 py-2">方法</span><span className="px-3 py-2">接口</span><span className="px-3 py-2">HTTP</span><span className="px-3 py-2">断言</span><span className="px-3 py-2">耗时</span></div>{selectedRun.items.map((item, index) => <div key={item.id} className="grid grid-cols-[48px_90px_minmax(180px,1fr)_90px_100px_100px] border-b border-border/30 text-xs"><span className="px-3 py-3 text-text-tertiary">{index + 1}</span><span className="px-3 py-3 font-semibold text-accent">{item.method}</span><div className="min-w-0 px-3 py-3"><div className="truncate font-medium">{item.caseName}</div><div className="mt-1 truncate font-mono text-[10px] text-text-tertiary">{item.url}</div>{item.errorMessage && <div className="mt-1 break-words text-[11px] text-danger">{item.errorMessage}</div>}</div><span className={`px-3 py-3 ${item.status === "success" ? "text-success" : "text-danger"}`}>{item.statusCode || item.status}</span><span className="px-3 py-3 text-text-secondary">{item.assertionPassed}/{item.assertionTotal}</span><span className="px-3 py-3 text-text-secondary"><Clock className="mr-1 inline h-3 w-3" />{durationText(item.duration)}</span></div>)}{selectedRun.items.length === 0 && <div className="py-12 text-center text-xs text-text-tertiary">{selectedRun.status === "running" ? "集合正在执行，请稍后刷新报告" : "没有执行明细"}</div>}</div></div>
          </div>
        </div>
      )}

      {autoHtml && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label="自动化测试报告详情">
          <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-border bg-bg-card shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-border/60 px-4 py-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2"><h2 className="truncate text-sm font-semibold">{autoDetail?.name}</h2><StatusBadge status={autoDetail?.status || "failed"} size="sm" /></div>
                <p className="mt-1 text-[11px] text-text-tertiary">通过 {autoDetail?.passedCount ?? 0}/{autoDetail?.totalCount ?? 0} · {durationText(autoDetail?.duration)} · {autoProjects.find((project) => project.id === autoProjectId)?.name || ""}</p>
              </div>
              <div className="flex shrink-0 gap-1">
                <button onClick={exportAutoHtml} className="flex h-8 w-8 items-center justify-center rounded text-text-secondary hover:bg-bg-elevated" title="导出 HTML 报告"><Download className="h-4 w-4" /></button>
                <button onClick={exportAutoJson} className="flex h-8 w-8 items-center justify-center rounded text-text-secondary hover:bg-bg-elevated" title="导出 JSON"><FileJson className="h-4 w-4" /></button>
                <button onClick={() => { setAutoHtml(""); setAutoDetail(null); }} className="flex h-8 w-8 items-center justify-center rounded text-text-secondary hover:bg-bg-elevated" title="关闭"><X className="h-4 w-4" /></button>
              </div>
            </div>
            <iframe title="自动化测试报告内容" srcDoc={autoHtml} className="min-h-0 w-full flex-1 bg-white" />
          </div>
        </div>
      )}
    </div>
  );
}
