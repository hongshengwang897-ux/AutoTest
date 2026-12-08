import { useEffect, useState } from "react";
import { ChevronRight, Download, FileJson, RefreshCw } from "lucide-react";
import { autotestService } from "@/api/services";
import { Tag } from "@/components/ui/DataTable";
import { Button } from "@/components/ui/Form";
import { toast } from "@/components/ui/Toast";
import type { ApiReport } from "@/types/autotest";

const escapeHtml = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function safeFilename(name: string): string {
  return (name || "report").replace(/[\\/:*?"<>|]/g, "_").slice(0, 60);
}

function downloadText(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** 报告详情 → 自包含 HTML（离线可看 / 可打印，失败步骤默认展开） */
function buildReportHtml(d: any): string {
  const ok = d.status === "success";
  const steps: any[] = Array.isArray(d.details) ? d.details : [];
  const stepHtml = steps.map((s: any, i: number) => {
    const req = s.request || {};
    const resp = s.response || {};
    const validators: any[] = Array.isArray(s.validators) ? s.validators : [];
    const extracted = s.extractedVariables || {};
    const assertionHtml = validators.length
      ? `<table><thead><tr><th>来源</th><th>目标</th><th>比较器</th><th>期望</th><th>实际</th><th>结果</th></tr></thead><tbody>${validators.map((v: any) =>
          `<tr><td>${escapeHtml(v.source || "")}</td><td class="mono">${escapeHtml(v.target || "-")}</td><td>${escapeHtml(v.operator || "")}</td><td class="mono">${escapeHtml(v.expected ?? "")}</td><td class="mono">${escapeHtml(v.actual ?? "")}</td><td class="${v.passed ? "ok" : "fail"}">${v.passed ? "通过" : "失败"}</td></tr>`).join("")}</tbody></table>`
      : `<p class="muted">无断言</p>`;
    const extractedHtml = Object.keys(extracted || {}).length
      ? `<table><thead><tr><th>变量名</th><th>值</th></tr></thead><tbody>${Object.entries(extracted).map(([k, v]) =>
          `<tr><td class="mono">${escapeHtml(k)}</td><td class="mono">${escapeHtml(String(v))}</td></tr>`).join("")}</tbody></table>`
      : "";
    return `<details class="step" ${s.success ? "" : "open"}>
<summary><span class="badge ${s.success ? "ok" : "fail"}">${s.success ? "通过" : "失败"}</span><span class="mono">#${i + 1}　${escapeHtml(String(req.method || "GET").toUpperCase())} ${escapeHtml(req.url || "-")}</span></summary>
<div class="body">
<h4>请求</h4><pre>${escapeHtml(JSON.stringify(req, null, 2))}</pre>
<h4>响应（${escapeHtml(resp?.statusCode ?? "—")}）</h4><pre>${escapeHtml(typeof resp?.body === "string" ? resp.body.slice(0, 4000) : JSON.stringify(resp ?? {}, null, 2))}</pre>
<h4>断言</h4>${assertionHtml}
${extractedHtml ? `<h4>提取变量</h4>${extractedHtml}` : ""}
</div></details>`;
  }).join("");

  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${escapeHtml(d.name)} — 测试报告</title>
<style>
* { box-sizing: border-box; }
body { font: 13px/1.6 "Segoe UI","PingFang SC","Microsoft YaHei",sans-serif; color:#172033; margin:0; background:#f3f6fa; }
.wrap { max-width: 960px; margin: 0 auto; padding: 24px 16px 48px; }
header { display:flex; align-items:center; gap:12px; flex-wrap:wrap; }
h1 { font-size: 20px; margin: 0; }
.badge { display:inline-block; padding:2px 10px; border-radius:999px; font-size:12px; font-weight:600; }
.badge.ok { background:#ecfdf5; color:#059669; border:1px solid #a7f3d0; }
.badge.fail { background:#fef2f2; color:#dc2626; border:1px solid #fecaca; }
.badge.big { font-size:14px; padding:4px 14px; }
.meta { display:grid; grid-template-columns:repeat(auto-fit,minmax(140px,1fr)); gap:10px; margin:16px 0; }
.card { background:#fff; border:1px solid #e2e8f0; border-radius:10px; padding:10px 14px; }
.card b { display:block; font-size:15px; margin-top:2px; }
.card span { color:#64748b; font-size:12px; }
.step { background:#fff; border:1px solid #e2e8f0; border-radius:10px; margin:10px 0; }
summary { cursor:pointer; padding:10px 14px; display:flex; align-items:center; gap:10px; }
.mono { font-family: Consolas,"JetBrains Mono",monospace; }
.body { border-top:1px solid #eef2f7; padding:12px 14px; }
h4 { margin:12px 0 6px; font-size:13px; color:#475569; }
pre { background:#f1f5f9; border-radius:8px; padding:10px; overflow:auto; max-height:320px; white-space:pre-wrap; word-break:break-all; font-size:12px; margin:0; }
table { width:100%; border-collapse:collapse; background:#fff; }
th, td { border:1px solid #e2e8f0; padding:6px 8px; text-align:left; font-size:12px; }
th { background:#f8fafc; color:#475569; }
td.ok { color:#059669; font-weight:600; } td.fail { color:#dc2626; font-weight:600; }
.muted { color:#94a3b8; font-size:12px; }
footer { margin-top:24px; color:#94a3b8; font-size:12px; text-align:center; }
</style></head>
<body><div class="wrap">
<header><h1>${escapeHtml(d.name)}</h1><span class="badge big ${ok ? "ok" : "fail"}">${ok ? "成功" : "失败"}</span></header>
<section class="meta">
<div class="card"><span>通过 / 总数</span><b>${Number(d.passedCount) || 0} / ${Number(d.totalCount) || 0}</b></div>
<div class="card"><span>失败数</span><b>${Number(d.failedCount) || 0}</b></div>
<div class="card"><span>总耗时</span><b>${Number(d.duration) || 0} ms</b></div>
<div class="card"><span>步骤明细</span><b>${steps.length}</b></div>
<div class="card"><span>导出时间</span><b>${escapeHtml(new Date().toLocaleString("zh-CN", { hour12: false }))}</b></div>
</section>
${stepHtml || '<p class="muted">本报告没有步骤明细。</p>'}
<footer>由 AutoTest 平台导出 · 接口自动化测试报告</footer>
</div></body></html>`;
}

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
