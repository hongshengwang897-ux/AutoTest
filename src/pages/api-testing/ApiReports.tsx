import { useEffect, useState } from "react";
import { ChevronRight, RefreshCw, XCircle, CheckCircle2 } from "lucide-react";
import { wharttestService } from "@/api/services";
import type { ApiReport } from "@/types/wharttest";

/** 页签 5：测试报告 — 列表 + 步骤级详情（request/response/断言/提取变量） */
export default function ApiReports({ projectId }: { projectId: string }) {
  const [reports, setReports] = useState<ApiReport[]>([]);
  const [activeId, setActiveId] = useState("");
  const [detail, setDetail] = useState<any | null>(null);
  const [message, setMessage] = useState("");
  const flash = (t: string) => { setMessage(t); setTimeout(() => setMessage(""), 2500); };

  const load = async () => {
    const res = await wharttestService.apiReports.list({ projectId });
    if (res.ok) setReports(res.data.items);
    else flash(res.error || "加载失败");
  };
  useEffect(() => { void load(); }, [projectId]);

  const open = async (id: string) => {
    setActiveId(id);
    const res = await wharttestService.apiReports.get(id);
    if (res.ok) setDetail(res.data); else flash(res.error || "加载详情失败");
  };

  return (
    <div className="h-full flex gap-3">
      {message && <div className="fixed bottom-4 right-4 z-50 px-4 py-2 rounded border border-accent/40 bg-bg-card text-sm shadow-xl">{message}</div>}
      <aside className="w-72 shrink-0 rounded-lg border border-border/60 bg-bg-card p-2 flex flex-col">
        <div className="flex items-center justify-between px-1 py-1">
          <span className="text-xs font-semibold">报告 ({reports.length})</span>
          <button onClick={() => void load()} className="p-1 text-text-tertiary hover:text-accent"><RefreshCw className="w-3.5 h-3.5" /></button>
        </div>
        <div className="flex-1 overflow-auto">
          {reports.map((r) => (
            <div key={r.id} className={`flex items-center rounded px-2 py-1.5 cursor-pointer text-xs ${activeId === r.id ? "bg-accent/10 text-accent" : "hover:bg-bg-elevated"}`} onClick={() => void open(r.id)}>
              {r.status === "success" ? <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0" /> : <XCircle className="w-3.5 h-3.5 text-danger shrink-0" />}
              <span className="flex-1 truncate ml-1.5">{r.name}</span>
              <span className="text-[10px] text-text-tertiary">{r.passedCount}/{r.totalCount}</span>
            </div>
          ))}
          {reports.length === 0 && <div className="py-8 text-center text-xs text-text-tertiary">暂无报告，执行任务后生成</div>}
        </div>
      </aside>
      <section className="flex-1 min-w-0 flex flex-col">
        {!detail && <div className="flex-1 flex items-center justify-center text-xs text-text-tertiary">选择左侧报告查看详情</div>}
        {detail && (
          <>
            <div className="rounded-lg border border-border/60 bg-bg-card p-3 mb-3 shrink-0 grid grid-cols-4 gap-3 text-xs">
              <div><span className="text-text-tertiary">名称</span><div className="font-medium mt-0.5">{detail.name}</div></div>
              <div><span className="text-text-tertiary">状态</span><div className={`mt-0.5 font-medium ${detail.status === "success" ? "text-success" : "text-danger"}`}>{detail.status}</div></div>
              <div><span className="text-text-tertiary">通过/总数</span><div className="mt-0.5 font-medium">{detail.passedCount}/{detail.totalCount}</div></div>
              <div><span className="text-text-tertiary">明细条数</span><div className="mt-0.5 font-medium">{detail.details?.length ?? 0}</div></div>
            </div>
            <div className="flex-1 min-h-0 overflow-auto space-y-2">
              {(detail.details || []).map((d: any, i: number) => (
                <details key={d.id || i} className="rounded-lg border border-border/60 bg-bg-card">
                  <summary className="px-3 py-2.5 cursor-pointer flex items-center gap-2 text-xs">
                    <ChevronRight className="w-3.5 h-3.5 text-text-tertiary" />
                    {d.success ? <CheckCircle2 className="w-3.5 h-3.5 text-success" /> : <XCircle className="w-3.5 h-3.5 text-danger" />}
                    <span className="flex-1 truncate">{d.request?.method} {d.request?.url}</span>
                  </summary>
                  <div className="px-3 pb-3 space-y-2 text-[11px]">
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
