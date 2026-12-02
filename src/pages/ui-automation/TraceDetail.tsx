import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import { wharttestService } from "@/api/services";
import { useProjectStore } from "@/store/projectStore";

interface TraceStep { stepId: string; name: string; startedAt: string; endedAt: string; }

/** 执行 Trace 详情 — 步骤时间线 + 日志。路由参数名是 :id，故用 useParams 取。 */
export default function TraceDetail() {
  const { id } = useParams<{ id: string }>();
  const executionId = id || "";
  const currentProjectId = useProjectStore((s) => s.currentProjectId);
  const [steps, setSteps] = useState<TraceStep[]>([]);
  const [log, setLog] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  const load = async () => {
    if (!executionId) { setMessage("缺少执行 ID"); return; }
    setLoading(true);
    const res = await wharttestService.getTrace(executionId, currentProjectId);
    if (res.ok) {
      let data: any = {};
      try { data = typeof res.data?.traceData === "string" ? JSON.parse(res.data.traceData) : (res.data?.traceData || {}); } catch { data = {}; }
      setSteps(Array.isArray(data.steps) ? data.steps : []);
      setLog(res.data?.log || "");
    } else {
      setMessage(res.error || "加载 Trace 失败");
    }
    setLoading(false);
  };

  useEffect(() => { void load(); }, [executionId]);

  return (
    <div className="h-full flex flex-col gap-3">
      {message && <div className="px-3 py-2 rounded border border-danger/40 bg-bg-card text-xs text-danger">{message}</div>}
      <div className="flex items-center justify-between shrink-0">
        <h2 className="text-sm font-semibold">执行 Trace <span className="text-[10px] text-text-tertiary font-normal font-mono">{executionId}</span></h2>
        <button onClick={() => void load()} className="btn-secondary !py-1.5 !px-2.5" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></button>
      </div>

      <section className="flex-1 min-h-0 overflow-auto rounded-lg border border-border/60 bg-bg-card p-3">
        <div className="text-xs font-semibold text-text-secondary mb-2">步骤时间线</div>
        {steps.length === 0 ? (
          <div className="py-8 text-center text-xs text-text-tertiary">无步骤数据</div>
        ) : (
          <ol className="space-y-1">
            {steps.map((s, i) => (
              <li key={s.stepId || i} className="flex items-start gap-2 px-2 py-1.5 rounded hover:bg-bg-elevated/40 text-xs">
                <span className="w-5 shrink-0 text-text-tertiary font-mono">{i + 1}</span>
                <span className="flex-1 min-w-0 truncate">{s.name}</span>
                <span className="shrink-0 font-mono text-text-tertiary text-[11px]">{s.startedAt} → {s.endedAt}</span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="shrink-0 rounded-lg border border-border/60 bg-bg-card p-3">
        <div className="text-xs font-semibold text-text-secondary mb-2">日志</div>
        <pre className="text-[11px] font-mono whitespace-pre-wrap max-h-56 overflow-auto">{log || "（无日志）"}</pre>
      </section>
    </div>
  );
}
