import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import { autotestService } from "@/api/services";
import { toast } from "@/components/ui/Toast";
import { Button } from "@/components/ui/Form";

interface TraceStep {
  stepId: string; name: string; startedAt?: string; endedAt?: string;
  status?: string; message?: string; duration?: number;
}

interface TraceDetailProps {
  projectId: string;
}

const STEP_STATUS_STYLE: Record<string, { dot: string; text: string; label: string }> = {
  success: { dot: "bg-success border-success", text: "text-success", label: "成功" },
  failed: { dot: "bg-danger border-danger", text: "text-danger", label: "失败" },
  error: { dot: "bg-danger border-danger", text: "text-danger", label: "错误" },
  skipped: { dot: "bg-text-tertiary border-text-tertiary", text: "text-text-tertiary", label: "跳过" },
};

function stepStyle(status?: string) {
  return STEP_STATUS_STYLE[String(status || "")] || { dot: "border-accent bg-bg-card", text: "text-text-tertiary", label: "" };
}

// FIX-C12: 执行中自动刷新参数（3s 一次，最多 100 次 ≈ 5 分钟）
const TRACE_POLL_INTERVAL_MS = 3000;
const TRACE_POLL_MAX_TICKS = 100;

// FIX-C11: 日志可能带终端 ANSI 颜色转义，渲染前剥离
const stripAnsi = (v: unknown): string => String(v ?? "").replace(/\u001b\[\d+m/g, "");

/** 执行 Trace 详情 — 步骤时间线（状态/消息/耗时）+ 日志。路由参数名是 :id，故用 useParams 取。 */
export default function TraceDetail({ projectId }: TraceDetailProps) {
  const { id } = useParams<{ id: string }>();
  const executionId = id || "";
  const currentProjectId = projectId;
  const [steps, setSteps] = useState<TraceStep[]>([]);
  const [log, setLog] = useState("");
  const [loading, setLoading] = useState(false);
  // FIX-C12: 执行状态（1=执行中）与结束时间，用于决定是否继续自动刷新
  const [execStatus, setExecStatus] = useState<number | null>(null);
  const [finishedAt, setFinishedAt] = useState("");
  const pollTicksRef = useRef(0);

  const load = useCallback(async () => {
    if (!executionId) { toast.warning("缺少执行 ID"); return; }
    setLoading(true);
    try {
      const [res, execRes] = await Promise.all([
        autotestService.getTrace(executionId, currentProjectId),
        // FIX-C12: trace 接口只回 traceData/log，需要额外取执行行判断 status/finishedAt
        autotestService.uiExecutions.get(executionId, currentProjectId),
      ]);
      if (res.ok) {
        let data: any = {};
        try { data = typeof res.data?.traceData === "string" ? JSON.parse(res.data.traceData) : (res.data?.traceData || {}); } catch { data = {}; }
        setSteps(Array.isArray(data.steps) ? data.steps : []);
        setLog(res.data?.log || "");
      } else {
        toast.error(res.error || "加载 Trace 失败");
      }
      if (execRes.ok && execRes.data) {
        setExecStatus(Number(execRes.data.status));
        setFinishedAt(String(execRes.data.endTime || ""));
      }
    } finally {
      setLoading(false);
    }
  }, [executionId, currentProjectId]);

  useEffect(() => {
    setSteps([]);
    setLog("");
    setExecStatus(null);
    setFinishedAt("");
    pollTicksRef.current = 0;
    void load();
  }, [load]);

  // FIX-C12: 执行中（status=1 且未到终态）每 3s 自动刷新，最多 100 次；拿到结束时间后停止
  useEffect(() => {
    const running = Number(execStatus) === 1 && !finishedAt;
    if (!running) { pollTicksRef.current = 0; return; }
    const timer = setInterval(() => {
      pollTicksRef.current += 1;
      if (pollTicksRef.current > TRACE_POLL_MAX_TICKS) { clearInterval(timer); return; }
      void load();
    }, TRACE_POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [execStatus, finishedAt, load]);

  const running = Number(execStatus) === 1 && !finishedAt;

  return (
    <div className="h-full flex flex-col gap-3">
      <div className="flex items-center justify-between shrink-0">
        <h2 className="text-sm font-semibold">
          执行 Trace <span className="text-[10px] text-text-tertiary font-normal font-mono">{executionId}</span>
          {/* FIX-C12: 执行中给出自动刷新提示，避免用户以为页面卡住 */}
          {running && <span className="ml-2 text-[10px] font-normal text-accent">执行中，自动刷新中…</span>}
        </h2>
        <Button variant="secondary" onClick={() => void load()} className="!py-1.5 !px-2.5" title="刷新"><RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /></Button>
      </div>

      <section className="flex-1 min-h-0 overflow-auto rounded-lg border border-border/60 bg-bg-card p-3">
        <div className="text-xs font-semibold text-text-secondary mb-2">步骤时间线</div>
        {steps.length === 0 ? (
          <div className="py-8 text-center text-xs text-text-tertiary">
            {/* FIX-C12: 无步骤数据且执行中时明确提示正在自动刷新 */}
            {running ? "执行中，自动刷新中…" : "无步骤数据"}
          </div>
        ) : (
          <ol className="space-y-1">
            {steps.map((s, i) => {
              const style = stepStyle(s.status);
              return (
                <li key={s.stepId || i} className="relative border-l-2 border-accent/30 pl-4 py-1.5 hover:bg-bg-elevated/40 text-xs">
                  <span className={`absolute left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 w-3 h-3 rounded-full border-2 ${style.dot}`} />
                  <div className="flex items-center gap-2">
                    <span className="w-5 shrink-0 text-text-tertiary font-mono">{i + 1}</span>
                    <span className="flex-1 min-w-0 truncate">{s.name}</span>
                    {s.status && <span className={`shrink-0 font-medium ${style.text}`}>{style.label || s.status}</span>}
                    {typeof s.duration === "number" && s.duration > 0 && (
                      <span className="shrink-0 font-mono text-text-tertiary text-[11px]">{s.duration}ms</span>
                    )}
                  </div>
                  {s.message && <div className="mt-0.5 pl-7 text-[11px] text-text-tertiary break-all">{stripAnsi(s.message)}</div>}
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section className="shrink-0 rounded-lg border border-border/60 bg-bg-card p-3">
        <div className="text-xs font-semibold text-text-secondary mb-2">日志</div>
        <pre className="text-[11px] font-mono whitespace-pre-wrap max-h-56 overflow-auto rounded bg-bg p-3">{stripAnsi(log) || "（无日志）"}</pre>
      </section>
    </div>
  );
}
