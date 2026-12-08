import { useEffect, useState } from "react";
import { ChevronRight, Download, FileJson, RefreshCw } from "lucide-react";
import { autotestService } from "@/api/services";
import { Tag } from "@/components/ui/DataTable";
import { Button } from "@/components/ui/Form";
import { toast } from "@/components/ui/Toast";
import { buildReportHtml, downloadText, safeFilename, stamp } from "@/utils/report-export";
import type { ApiReport } from "@/types/autotest";

/** 页签 5：测试报告 — 列表 + 步骤级详情（request/response/断言/提取变量） */
export default function ApiReports({ projectId }: { projectId: string }) {
  const [reports, setReports] = useState<ApiReport[]>([]);
  const [total, setTotal] = useState(0);
  const [activeId, setActiveId] = useState("");
  const [detail, setDetail] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [exportingId, setExportingId] = useState("");

  const load = async () => {
    setLoading(true);
    setLoadError("");
    setActiveId("");
    setDetail(null);
    const res = await autotestService.apiReports.list({ projectId });
    if (res.ok) {
      setReports(res.data.items || []);
      setTotal(Number((res.data as any).total ?? (res.data.items || []).length));
    } else {
      setReports([]);
      setTotal(0);
      setLoadError(res.error || "加载失败");
      toast.error(res.error || "加载失败");
    }
    setLoading(false);
  };
  useEffect(() => { void load(); }, [projectId]);

  const open = async (id: string) => {
    setActiveId(id);
    const res = await autotestService.apiReports.get(id, projectId);
    if (res.ok) setDetail(res.data); else toast.error(res.error || "加载详情失败");
  };

  const exportHtml = (data: any) => {
    downloadText(`report-${safeFilename(String(data.name || ""))}-${stamp()}.html`, buildReportHtml(data), "text/html;charset=utf-8");
    toast.success("HTML 报告已导出");
  };
  const exportJson = (data: any) => {
    downloadText(`report-${safeFilename(String(data.name || ""))}-${stamp()}.json`, JSON.stringify(data, null, 2), "application/json;charset=utf-8");
    toast.success("JSON 报告已导出");
  };
  const exportRow = async (r: ApiReport) => {
    setExportingId(r.id);
    try {
      const res = await autotestService.apiReports.get(r.id, projectId);
      if (!res.ok) { toast.error(res.error || "导出失败"); return; }
      exportHtml(res.data);
    } finally {
      setExportingId("");
    }
  };

  return (
    <div className="h-full flex gap-3">
      <aside className="w-72 shrink-0 rounded-lg border border-border/60 bg-bg-card p-2 flex flex-col">
        <div className="flex items-center justify-between px-1 py-1">
          <span className="text-xs font-semibold">报告 ({total})</span>
          <button onClick={() => void load()} className="p-1 text-text-tertiary hover:text-accent"><RefreshCw className="w-3.5 h-3.5" /></button>
        </div>
        <div className="flex-1 overflow-auto space-y-1">
          {reports.map((r) => (
            <div
              key={r.id}
              onClick={() => void open(r.id)}
              className={`group flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer text-xs transition-colors ${activeId === r.id ? "bg-accent/10 text-accent" : "hover:bg-bg-elevated"}`}
            >
              <Tag color={r.status === "success" ? "green" : "red"}>{r.status === "success" ? "成功" : "失败"}</Tag>
              <span className="flex-1 truncate">{r.name}</span>
              <span className={`text-[10px] ${activeId === r.id ? "text-accent/80" : "text-text-tertiary"}`}>{r.passedCount}/{r.totalCount}</span>
              <button
                onClick={(e) => { e.stopPropagation(); void exportRow(r); }}
                disabled={exportingId === r.id}
                className="hidden group-hover:block p-0.5 text-text-tertiary hover:text-accent disabled:opacity-40"
                title="导出 HTML 报告"
              >
                <Download className={`w-3 h-3 ${exportingId === r.id ? "animate-spin" : ""}`} />
              </button>
            </div>
          ))}
          {loading && <div className="py-8 text-center text-xs text-text-tertiary">加载中...</div>}
           {!loading && loadError && <div className="space-y-2 py-8 text-center text-xs text-danger"><div>{loadError}</div><Button variant="secondary" onClick={() => void load()} className="!py-1.5 !px-2.5">重试</Button></div>}
           {!loading && !loadError && reports.length === 0 && <div className="py-8 text-center text-xs text-text-tertiary">暂无报告，执行任务后生成</div>}
        </div>
      </aside>
      <section className="flex-1 min-w-0 flex flex-col">
        {!detail && <div className="flex-1 flex items-center justify-center text-xs text-text-tertiary">选择左侧报告查看详情</div>}
        {detail && (
          <>
            <div className="flex justify-end gap-2 mb-2 shrink-0">
              <Button variant="secondary" onClick={() => exportHtml(detail)} className="!py-1.5 !px-2.5"><Download className="w-3.5 h-3.5" /> 导出 HTML</Button>
              <Button variant="secondary" onClick={() => exportJson(detail)} className="!py-1.5 !px-2.5"><FileJson className="w-3.5 h-3.5" /> 导出 JSON</Button>
            </div>
            <div className="rounded-lg border border-border/60 bg-bg-card p-3 mb-3 shrink-0 grid grid-cols-4 gap-3 text-xs">
              <div><span className="text-text-tertiary">名称</span><div className="font-medium mt-0.5">{detail.name}</div></div>
              <div><span className="text-text-tertiary">状态</span><div className="mt-0.5"><Tag color={detail.status === "success" ? "green" : "red"}>{detail.status === "success" ? "成功" : "失败"}</Tag></div></div>
              <div><span className="text-text-tertiary">通过/总数</span><div className="mt-0.5 font-medium">{detail.passedCount}/{detail.totalCount}</div></div><div><span className="text-text-tertiary">耗时</span><div className="mt-0.5 font-medium">{detail.duration ?? 0} ms</div></div>
              <div><span className="text-text-tertiary">明细条数</span><div className="mt-0.5 font-medium">{detail.details?.length ?? 0}</div></div>
            </div>
            <div className="flex-1 min-h-0 overflow-auto space-y-2">
              {(detail.details || []).map((d: any, i: number) => (
                <details key={d.id || i} className="rounded-lg border border-border/60 bg-bg-card">
                  <summary className="px-3 py-2.5 cursor-pointer flex items-center gap-2 text-xs">
                    <ChevronRight className="w-3.5 h-3.5 text-text-tertiary" />
                    <Tag color={d.success ? "green" : "red"}>{d.success ? "通过" : "失败"}</Tag>
                    <span title={`${d.request?.method} ${d.request?.url}`} className="flex-1 truncate font-mono text-accent">{d.request?.method} {d.request?.url || "-"}</span>
                  </summary>
                  <div className="px-3 pb-3 space-y-2 text-[11px] border-t border-border/40 pt-2">
                    <div><span className="text-text-tertiary">请求</span><pre className="mt-1 max-h-32 overflow-auto rounded bg-bg-elevated/60 p-2 font-mono whitespace-pre-wrap">{JSON.stringify(d.request, null, 2)}</pre></div>
                    <div><span className="text-text-tertiary">响应（{d.response?.statusCode ?? "—"}）</span><pre className="mt-1 max-h-40 overflow-auto rounded bg-bg-elevated/60 p-2 font-mono whitespace-pre-wrap">{typeof d.response?.body === "string" ? d.response.body.slice(0, 2000) : JSON.stringify(d.response, null, 2)}</pre></div>
                    <div><span className="text-text-tertiary">断言</span><pre className="mt-1 max-h-32 overflow-auto rounded bg-bg-elevated/60 p-2 font-mono whitespace-pre-wrap">{JSON.stringify(d.validators, null, 2)}</pre></div>
                    {Object.keys(d.extractedVariables || {}).length > 0 && (
                      <div><span className="text-text-tertiary">提取变量</span><pre className="mt-1 rounded bg-bg-elevated/60 p-2 font-mono whitespace-pre-wrap">{JSON.stringify(d.extractedVariables, null, 2)}</pre></div>
                    )}
                  </div>
                </details>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
