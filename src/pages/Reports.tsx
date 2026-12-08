/**
 * 报告中心 — 自动化测试报告（按项目隔离）
 * 数据源：接口自动化 → 测试任务执行后生成的 api_reports
 * 支持：项目切换 / 搜索 / 状态过滤 / iframe 查看 HTML 报告 / 导出 HTML·JSON
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, ChevronDown, Download, Eye, Loader2, Search, X, FileJson } from "lucide-react";
import StatusBadge from "@/components/StatusBadge";
import { autotestService, projectsService } from "@/api/services";
import { buildReportHtml, downloadText, safeFilename, stamp } from "@/utils/report-export";
import { useProjectStore } from "@/store/projectStore";
import type { ApiReport } from "@/types/autotest";

function durationText(duration?: number) {
  if (!duration) return "-";
  if (duration < 1000) return `${duration} ms`;
  return `${(duration / 1000).toFixed(1)} s`;
}

function formatDateTime(value?: string) {
  // startTime 为空或非法时显示 "—"，避免 "Invalid Date"
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("zh-CN", { hour12: false });
}

export default function Reports() {
  const [autoItems, setAutoItems] = useState<ApiReport[]>([]);
  const [autoProjects, setAutoProjects] = useState<Array<{ id: string; name: string }>>([]);
  const [autoProjectId, setAutoProjectId] = useState("");
  const [autoLoading, setAutoLoading] = useState(false);
  const [autoDetail, setAutoDetail] = useState<any | null>(null);
  const [autoHtml, setAutoHtml] = useState("");
  const [detailLoading, setDetailLoading] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  // 项目列表（默认取最近使用的项目）+ 按项目加载报告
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

  useEffect(() => { void loadAutoReports(); }, [loadAutoReports]);

  const filteredAuto = useMemo(() => autoItems.filter((item) => {
    const matchesSearch = (item.name || "").toLowerCase().includes(search.toLowerCase());
    return matchesSearch && (statusFilter === "all" || item.status === statusFilter);
  }), [autoItems, search, statusFilter]);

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

  return (
    <div className="space-y-5 animate-fade-in">
      {message && <div className={`fixed bottom-20 lg:bottom-4 right-4 z-[60] px-4 py-2.5 rounded border shadow-xl text-sm ${message.type === "success" ? "bg-bg-card border-success/40 text-success" : "bg-bg-card border-danger/40 text-danger"}`}>{message.text}</div>}
      <div><h1 className="mb-1 text-xl font-bold">报告中心</h1><p className="text-sm text-text-tertiary">查看自动化测试的历史执行结果</p></div>

      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative">
          <select value={autoProjectId} onChange={(event) => setAutoProjectId(event.target.value)} className="input w-48 cursor-pointer appearance-none pr-8" aria-label="选择项目">
            <option value="">请选择项目</option>
            {autoProjects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" />
        </div>
        <span className="text-xs text-text-tertiary">自动化测试报告按项目隔离；在「接口自动化 → 测试任务」执行套件后生成</span>
        <span className="text-xs text-text-tertiary"><Activity className="mr-1 inline h-3.5 w-3.5 text-accent" />自动化测试报告</span>
      </div>

      <div className="flex items-center gap-3">
        <div className="relative min-w-0 flex-1"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" /><input placeholder="搜索自动化测试报告" value={search} onChange={(event) => setSearch(event.target.value)} className="input w-full pl-10" /></div>
        <div className="relative"><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="input w-32 cursor-pointer appearance-none pr-8"><option value="all">全部状态</option><option value="success">成功</option><option value="failed">失败</option></select><ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" /></div>
      </div>

      <div className="overflow-x-auto border-y border-border/60">
        <table className="w-full min-w-[720px]"><thead><tr className="border-b border-border/60 bg-bg-elevated/50"><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">报告名称</th><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">状态</th><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">结果</th><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">耗时</th><th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">执行时间</th><th className="px-4 py-3 text-right text-xs font-medium text-text-tertiary">操作</th></tr></thead>
          <tbody>{filteredAuto.map((report) => <tr key={report.id} className="border-b border-border/30 hover:bg-bg-elevated/30"><td className="px-4 py-3"><div className="text-sm font-medium">{report.name}</div><div className="text-[11px] text-text-tertiary">{report.id}</div></td><td className="px-4 py-3"><StatusBadge status={report.status} size="sm" /></td><td className="px-4 py-3"><span className="text-sm text-success">{report.passedCount}</span><span className="text-sm text-text-tertiary"> / {report.totalCount}</span>{report.failedCount > 0 && <span className="ml-2 text-xs text-danger">失败 {report.failedCount}</span>}</td><td className="px-4 py-3 text-sm text-text-secondary">{durationText(report.duration)}</td><td className="px-4 py-3 text-sm text-text-secondary">{formatDateTime(report.startTime)}</td><td className="px-4 py-3 text-right"><div className="flex items-center justify-end gap-1"><button onClick={() => void openAutoReport(report.id)} className="inline-flex h-8 w-8 items-center justify-center rounded text-text-secondary hover:bg-accent/15 hover:text-accent" title="查看报告"><Eye className="h-4 w-4" /></button><button onClick={() => void exportAutoRow(report)} className="inline-flex h-8 w-8 items-center justify-center rounded text-text-secondary hover:bg-accent/15 hover:text-accent" title="导出 HTML 报告"><Download className="h-4 w-4" /></button></div></td></tr>)}</tbody>
        </table>
        {autoLoading && <div className="py-8 text-center text-sm text-text-tertiary"><Loader2 className="mr-2 inline h-4 w-4 animate-spin" />加载中...</div>}
        {!autoLoading && filteredAuto.length === 0 && <div className="py-12 text-center text-sm text-text-tertiary">{autoProjectId ? "该项目暂无自动化测试报告" : "请先选择项目"}</div>}
      </div>

      <div className="text-sm text-text-tertiary">共 {filteredAuto.length} 条记录</div>
      {detailLoading && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"><Loader2 className="h-7 w-7 animate-spin text-accent" /></div>}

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
