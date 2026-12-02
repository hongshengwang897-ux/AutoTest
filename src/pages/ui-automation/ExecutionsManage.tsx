import { useCallback, useEffect, useState } from "react";
import { RefreshCw, ChevronDown, ChevronRight, Play, Activity } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { wharttestService } from "@/api/services";
import type { UiExecution, UiTestcase } from "@/types/wharttest";

const STATUS_TEXT: Record<number, { label: string; cls: string }> = {
  0: { label: "待执行", cls: "text-text-tertiary" },
  1: { label: "执行中", cls: "text-accent" },
  2: { label: "成功", cls: "text-success" },
  3: { label: "失败", cls: "text-danger" },
  4: { label: "错误", cls: "text-danger" },
};

interface StepResult { stepId: string; name: string; stepType: number; status: string; message: string; duration: number; }

/** 执行记录 + 批量执行 */
export default function ExecutionsManage({ projectId }: { projectId: string }) {
  const navigate = useNavigate();
  const [items, setItems] = useState<UiExecution[]>([]);
  const [cases, setCases] = useState<UiTestcase[]>([]);
  const [batches, setBatches] = useState<any[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selectedCaseIds, setSelectedCaseIds] = useState<Set<string>>(new Set());
  const [batchName, setBatchName] = useState("");
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState("");

  const flash = (t: string) => { setMessage(t); setTimeout(() => setMessage(""), 3000); };

  const load = useCallback(async () => {
    const [e, c, b] = await Promise.all([
      wharttestService.uiExecutions.list({ projectId }),
      wharttestService.uiTestcases.list({ projectId }),
      wharttestService.uiBatchExecutions.list({ projectId }),
    ]);
    if (e.ok) setItems(e.data?.items || []);
    if (c.ok) setCases(c.data?.items || []);
    if (b.ok) setBatches(b.data?.items || []);
  }, [projectId]);

  useEffect(() => { void load(); }, [load]);

  const toggleExpand = (id: string) => {
    setExpanded((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  };
  const toggleCase = (id: string) => {
    setSelectedCaseIds((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  };

  const runBatch = async () => {
    if (selectedCaseIds.size === 0) { flash("请选择至少一个用例"); return; }
    setRunning(true);
    const res = await wharttestService.runUiBatch({ projectId, name: batchName || "批量执行", caseIds: [...selectedCaseIds] });
    setRunning(false);
    flash(res.ok ? `批量完成：通过 ${res.data?.passed}/${res.data?.total}` : res.error || "批量执行失败");
    void load();
  };

  const parseResults = (raw: unknown): StepResult[] => {
    if (Array.isArray(raw)) return raw as StepResult[];
    if (typeof raw === "string") { try { return JSON.parse(raw); } catch { return []; } }
    return [];
  };

  return (
    <div className="h-full flex flex-col gap-3">
      {message && <div className="fixed bottom-4 right-4 z-50 px-4 py-2 rounded border border-accent/40 bg-bg-card text-sm shadow-xl">{message}</div>}

      {/* 批量执行 */}
      <section className="shrink-0 rounded-lg border border-border/60 bg-bg-card p-3">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-xs font-semibold text-text-secondary">批量执行</h3>
          <button onClick={() => void load()} className="btn-secondary !py-1 !px-2" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></button>
        </div>
        <div className="flex items-center gap-2 mb-2">
          <input value={batchName} onChange={(e) => setBatchName(e.target.value)} placeholder="批次名称（可选）" className="bg-bg-elevated border border-border/60 rounded px-2 py-1.5 text-xs outline-none focus:border-accent w-48" />
          <button onClick={() => void runBatch()} disabled={running} className="btn-primary !py-1.5 !px-2.5 disabled:opacity-40"><Play className="w-3.5 h-3.5" /> {running ? "执行中…" : `运行所选 (${selectedCaseIds.size})`}</button>
        </div>
        <div className="flex flex-wrap gap-1.5 max-h-24 overflow-auto">
          {cases.map((c) => (
            <label key={c.id} className={`flex items-center gap-1 px-2 py-1 rounded border text-xs cursor-pointer ${selectedCaseIds.has(c.id) ? "border-accent text-accent bg-accent/10" : "border-border/60 text-text-secondary"}`}>
              <input type="checkbox" checked={selectedCaseIds.has(c.id)} onChange={() => toggleCase(c.id)} className="accent-accent" />
              {c.name}
            </label>
          ))}
          {cases.length === 0 && <span className="text-xs text-text-tertiary">暂无用例可选</span>}
        </div>
        {batches.length > 0 && (
          <div className="mt-2 border-t border-border/40 pt-2">
            <div className="text-[10px] text-text-tertiary mb-1">最近批次</div>
            <div className="flex flex-wrap gap-2">
              {batches.slice(0, 6).map((b) => (
                <span key={b.id} className="px-2 py-0.5 rounded bg-bg-elevated text-[11px] text-text-secondary">
                  {b.name || b.id.slice(0, 6)} · {b.passedCases ?? 0}/{b.totalCases ?? 0} 通过
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 执行记录表 */}
      <section className="flex-1 min-h-0 flex flex-col">
        <div className="flex items-center justify-between mb-2 shrink-0">
          <h3 className="text-xs font-semibold text-text-secondary">执行记录 <span className="text-[10px] text-text-tertiary font-normal">({items.length})</span></h3>
        </div>
        <div className="flex-1 min-h-0 overflow-auto rounded-lg border border-border/60">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-bg-elevated/60 text-text-tertiary">
              <tr>
                <th className="w-8 px-2 py-2 border-b border-border/50"></th>
                <th className="text-left px-3 py-2 font-medium border-b border-border/50">用例</th>
                <th className="text-left px-3 py-2 font-medium border-b border-border/50">状态</th>
                <th className="text-left px-3 py-2 font-medium border-b border-border/50">触发</th>
                <th className="text-left px-3 py-2 font-medium border-b border-border/50">耗时</th>
                <th className="text-left px-3 py-2 font-medium border-b border-border/50">开始时间</th>
                <th className="w-24 px-3 py-2 border-b border-border/50">操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((row) => {
                const st = STATUS_TEXT[Number(row.status)] || { label: String(row.status), cls: "" };
                const isOpen = expanded.has(row.id);
                return (
                  <ExecutionRow key={row.id} row={row} statusText={st} open={isOpen} onToggle={() => toggleExpand(row.id)} onTrace={() => navigate(`/ui-automation/trace/${row.id}`)} parseResults={parseResults} />
                );
              })}
              {items.length === 0 && <tr><td colSpan={7} className="px-3 py-10 text-center text-text-tertiary">暂无执行记录</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function ExecutionRow({ row, statusText, open, onToggle, onTrace, parseResults }: {
  row: UiExecution; statusText: { label: string; cls: string }; open: boolean;
  onToggle: () => void; onTrace: () => void; parseResults: (raw: unknown) => StepResult[];
}) {
  const results = parseResults(row.stepResults);
  return (
    <>
      <tr className="hover:bg-bg-elevated/40">
        <td className="px-2 py-2 border-b border-border/30">
          <button onClick={onToggle} className="p-0.5 text-text-tertiary hover:text-accent">{open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}</button>
        </td>
        <td className="px-3 py-2 border-b border-border/30 font-mono text-text-secondary max-w-[10rem] truncate">{row.testCaseId}</td>
        <td className={`px-3 py-2 border-b border-border/30 ${statusText.cls}`}>{statusText.label}</td>
        <td className="px-3 py-2 border-b border-border/30">{row.triggerType || "manual"}</td>
        <td className="px-3 py-2 border-b border-border/30">{Number(row.duration) || 0}ms</td>
        <td className="px-3 py-2 border-b border-border/30 text-text-secondary">{row.startTime || "—"}</td>
        <td className="px-3 py-2 border-b border-border/30 whitespace-nowrap">
          <button onClick={onTrace} className="p-1 text-text-tertiary hover:text-accent" title="Trace"><Activity className="w-3.5 h-3.5" /></button>
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={7} className="px-6 py-3 bg-bg-elevated/30 border-b border-border/30">
            <div className="text-[10px] text-text-tertiary mb-1">步骤结果</div>
            <table className="w-full text-[11px] mb-2">
              <thead><tr className="text-text-tertiary"><th className="text-left py-1">步骤</th><th className="text-left py-1">类型</th><th className="text-left py-1">状态</th><th className="text-left py-1">消息</th></tr></thead>
              <tbody>
                {results.map((s, i) => (
                  <tr key={s.stepId || i}><td className="py-0.5 pr-2">{s.name}</td><td className="py-0.5 pr-2">{s.stepType}</td><td className="py-0.5 pr-2">{s.status}</td><td className="py-0.5 text-text-secondary">{s.message}</td></tr>
                ))}
                {results.length === 0 && <tr><td colSpan={4} className="py-1 text-text-tertiary">无步骤数据</td></tr>}
              </tbody>
            </table>
            <div className="text-[10px] text-text-tertiary mb-1">日志</div>
            <pre className="bg-bg-card border border-border/50 rounded p-2 text-[11px] font-mono whitespace-pre-wrap max-h-40 overflow-auto">{row.log || "（无日志）"}</pre>
          </td>
        </tr>
      )}
    </>
  );
}
