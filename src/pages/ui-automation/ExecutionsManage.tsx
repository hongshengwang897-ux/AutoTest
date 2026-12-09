import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, ChevronDown, ChevronRight, Play, Activity, Trash2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { autotestService } from "@/api/services";
import type { UiExecution, UiTestcase } from "@/types/autotest";
import { TextAction, Tag } from "@/components/ui/DataTable";
import Popconfirm from "@/components/ui/Popconfirm";
import { toast } from "@/components/ui/Toast";
import { TextInput, Button } from "@/components/ui/Form";

const STATUS_TEXT: Record<number, { label: string; color: "blue" | "green" | "red" | "gray" }> = {
  0: { label: "等待", color: "gray" },
  1: { label: "运行中", color: "blue" },
  2: { label: "成功", color: "green" },
  3: { label: "失败", color: "red" },
  4: { label: "错误", color: "red" },
};

// FIX-C11: 步骤类型映射，与 PageStepsManage 的 STEP_TYPES 保持一致；未知类型回退原文
const STEP_TYPE_LABELS: Record<number, string> = {
  0: "元素操作", 1: "断言", 2: "SQL", 3: "自定义变量", 4: "条件判断", 5: "Python",
};

// FIX-C11: 日志/错误信息里可能残留终端 ANSI 颜色转义（\u001b[31m 等），渲染前剥离
const stripAnsi = (v: unknown): string => String(v ?? "").replace(/\u001b\[\d+m/g, "");

// FIX-C11: 用例映射不到名称时显示短 id，而不是完整 32 位 id
const shortId = (id: string): string => (!id ? "—" : id.length > 10 ? `${id.slice(0, 8)}…` : id);

// FIX-C10: 轮询上限（100 次 × 3s ≈ 5 分钟），避免运行中记录永远挂着重刷
const POLL_INTERVAL_MS = 3000;
const POLL_MAX_TICKS = 100;

// FIX-C13: 后端通用列表按 sort_order 排序（ui_executions 无该列 → 全 0 → 最旧在前），
// 在消费侧按开始时间/创建时间倒序展示，最新执行在最上面
const sortNewestFirst = (list: UiExecution[]): UiExecution[] => [...list].sort((a, b) => {
  const ta = Date.parse(a.startTime || a.createdAt || "") || 0;
  const tb = Date.parse(b.startTime || b.createdAt || "") || 0;
  return tb - ta;
});

interface StepResult { stepId: string; name: string; stepType: number; status: string; message: string; duration: number; }

/** 执行记录 + 批量执行（可展开行结构保留） */
export default function ExecutionsManage({ projectId }: { projectId: string }) {
  const navigate = useNavigate();
  const [items, setItems] = useState<UiExecution[]>([]);
  const [cases, setCases] = useState<UiTestcase[]>([]);
  const [batches, setBatches] = useState<any[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selectedCaseIds, setSelectedCaseIds] = useState<Set<string>>(new Set());
  const [batchName, setBatchName] = useState("");
  const [running, setRunning] = useState(false);
  const [activeBatchId, setActiveBatchId] = useState("");
  // FIX-C10: 轮询计数（ref 不触发重渲染）+ 超限提示态
  const pollTicksRef = useRef(0);
  const [pollExhausted, setPollExhausted] = useState(false);

  const load = useCallback(async () => {
    const [e, c, b] = await Promise.all([
      autotestService.uiExecutions.list({ projectId }),
      autotestService.uiTestcases.list({ projectId }),
      autotestService.uiBatchExecutions.list({ projectId }),
    ]);
    if (e.ok) setItems(sortNewestFirst(e.data?.items || [])); // FIX-C13: 最新在前
    if (c.ok) setCases(c.data?.items || []);
    if (b.ok) setBatches(b.data?.items || []);
  }, [projectId]);

  // FIX-C10: 手动刷新时重置轮询预算（否则一次超限后即使重新发起执行也不再自动刷新）
  const refresh = useCallback(() => {
    pollTicksRef.current = 0;
    setPollExhausted(false);
    void load();
  }, [load]);

  useEffect(() => { void load(); }, [load]);

  // 执行为后台异步：存在「运行中」记录时每 3s 轮询刷新，全部终态后停止；FIX-C10: 最多 100 次（≈5 分钟）
  useEffect(() => {
    const hasRunning = items.some((e) => Number(e.status) === 1);
    const activeBatch = activeBatchId ? batches.find((b) => b.id === activeBatchId) : undefined;
    const batchRunning = !!activeBatch && Number(activeBatch.status) === 1;
    if (!hasRunning && !batchRunning) {
      // 全部终态：重置轮询预算，供下一次执行使用
      pollTicksRef.current = 0;
      setPollExhausted(false);
      return;
    }
    if (pollExhausted) return; // 已超限：停止自动刷新，等用户手动刷新
    const timer = setInterval(() => {
      pollTicksRef.current += 1;
      if (pollTicksRef.current >= POLL_MAX_TICKS) {
        // FIX-C10: 超限停止轮询并提示，避免页面无限轮询
        setPollExhausted(true);
        clearInterval(timer);
        return;
      }
      void load();
    }, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [items, batches, activeBatchId, load, pollExhausted]);

  useEffect(() => {
    if (!activeBatchId) return;
    const batch = batches.find((b) => b.id === activeBatchId);
    if (!batch || Number(batch.status) === 1) return;
    const label = Number(batch.status) === 2 ? "成功" : Number(batch.status) === 3 ? "部分失败" : "失败";
    toast[Number(batch.status) === 2 ? "success" : "warning"](`批次 ${activeBatchId} 已结束：${label}（${batch.passedCases ?? 0}/${batch.totalCases ?? 0} 通过）`);
    setActiveBatchId("");
  }, [batches, activeBatchId]);

  const toggleExpand = (id: string) => {
    setExpanded((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  };
  const toggleCase = (id: string) => {
    setSelectedCaseIds((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  };

  const runBatch = async () => {
    if (selectedCaseIds.size === 0) { toast.warning("请选择至少一个用例"); return; }
    setRunning(true);
    try {
      const res = await autotestService.runUiBatch({ projectId, name: batchName || "批量执行", caseIds: [...selectedCaseIds] });
      // 批量为后台执行：提交后立即返回 batchId，结果在本页轮询刷新
      if (res.ok) {
        setActiveBatchId(res.data.batchId);
        toast.success(`已提交批量执行（批次 ${res.data.batchId}），当前状态：运行中`);
      }
      else toast.error(res.error || "批量执行失败");
      void load();
    } finally {
      setRunning(false);
    }
  };

  const remove = async (row: UiExecution) => {
    const res = await autotestService.uiExecutions.remove(row.id, projectId);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("已删除"); void load();
  };

  const parseResults = (raw: unknown): StepResult[] => {
    if (Array.isArray(raw)) return raw as StepResult[];
    if (typeof raw === "string") { try { return JSON.parse(raw); } catch { return []; } }
    return [];
  };

  return (
    <div className="h-full flex flex-col gap-3">
      {/* 批量执行 */}
      <section className="shrink-0 rounded-lg border border-border/60 bg-bg-card p-3">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-xs font-semibold text-text-secondary">批量执行</h3>
          <Button variant="secondary" onClick={refresh} className="!py-1 !px-2" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></Button>
        </div>
        <div className="flex items-center gap-2 mb-2">
          <TextInput value={batchName} onChange={(e) => setBatchName(e.target.value)} placeholder="批次名称（可选）" className="w-48" />
          <Button onClick={() => void runBatch()} disabled={running} loading={running} className="!py-1.5 !px-2.5"><Play className="w-3.5 h-3.5" /> {running ? "执行中…" : `运行所选 (${selectedCaseIds.size})`}</Button>
        </div>
        <div className="flex flex-wrap gap-1.5 max-h-24 overflow-auto">
          {cases.map((c) => (
            <label key={c.id} className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-xs cursor-pointer ${selectedCaseIds.has(c.id) ? "border-accent text-accent bg-accent/10" : "border-border/60 text-text-secondary"}`}>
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
                  {b.name || b.id.slice(0, 6)} · {Number(b.status) === 1 ? "运行中" : Number(b.status) === 2 ? "成功" : Number(b.status) === 3 ? "部分失败" : Number(b.status) === 4 ? "失败" : "等待"} · {b.passedCases ?? 0}/{b.totalCases ?? 0} 通过
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 执行记录表 */}
      <section className="flex-1 min-h-0 flex flex-col">
        {/* FIX-C10: 轮询超限提示（存在长期未终态的记录时不再自动刷新） */}
        {pollExhausted && (
          <div className="mb-2 shrink-0 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
            存在长时间未完成的执行记录，已停止自动刷新；可点「刷新」重新拉取。
          </div>
        )}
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
                <th className="w-32 px-3 py-2 border-b border-border/50">操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((row) => {
                const st = STATUS_TEXT[Number(row.status)] || { label: String(row.status), color: "gray" as const };
                const isOpen = expanded.has(row.id);
                // FIX-C11: 「用例」列优先显示用例名（映射不到再显示短 id）
                const caseName = cases.find((c) => c.id === row.testCaseId)?.name || "";
                return (
                  <ExecutionRow key={row.id} row={row} caseName={caseName} status={st} open={isOpen} onToggle={() => toggleExpand(row.id)} onTrace={() => navigate(`/ui-automation/trace/${row.id}`)} onRemove={() => void remove(row)} parseResults={parseResults} />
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

function ExecutionRow({ row, caseName, status, open, onToggle, onTrace, onRemove, parseResults }: {
  row: UiExecution; caseName: string; status: { label: string; color: "blue" | "green" | "red" | "gray" }; open: boolean;
  onToggle: () => void; onTrace: () => void; onRemove: () => void; parseResults: (raw: unknown) => StepResult[];
}) {
  const results = parseResults(row.stepResults);
  // FIX-C11: 错误信息也可能带 ANSI 转义，统一剥离后再渲染
  const errorText = stripAnsi(row.errorMessage);
  return (
    <>
      <tr className="hover:bg-bg-elevated/40">
        <td className="px-2 py-2 border-b border-border/30">
          <button onClick={onToggle} className="p-0.5 text-text-tertiary hover:text-accent">{open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}</button>
        </td>
        {/* FIX-C11: 用例列优先显示名称，映射不到再显示短 id（原样 32 位 id 可读性差） */}
        <td className="px-3 py-2 border-b border-border/30 text-text-secondary max-w-[10rem] truncate" title={caseName || row.testCaseId}>
          {caseName || <span className="font-mono text-text-tertiary">{shortId(row.testCaseId)}</span>}
        </td>
        <td className="px-3 py-2 border-b border-border/30"><Tag color={status.color}>{status.label}</Tag></td>
        <td className="px-3 py-2 border-b border-border/30">{row.triggerType || "manual"}</td>
        <td className="px-3 py-2 border-b border-border/30">{Number(row.duration) || 0}ms</td>
        <td className="px-3 py-2 border-b border-border/30 text-text-secondary">{row.startTime || "—"}</td>
        <td className="px-3 py-2 border-b border-border/30 whitespace-nowrap">
          <div className="inline-flex items-center gap-0.5">
            <TextAction icon={<Activity className="w-3 h-3" />} label="Trace" onClick={onTrace} />
            <Popconfirm title="确定删除该执行记录？" onConfirm={onRemove}>
              <TextAction icon={<Trash2 className="w-3 h-3" />} label="删除" danger onClick={() => {}} />
            </Popconfirm>
          </div>
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={7} className="px-6 py-3 border-b border-border/30">
            <div className="rounded-lg border bg-bg-elevated/30 p-3">
              {/* FIX-C11: 展开行补上 errorMessage（数据里有但之前完全没渲染） */}
              {errorText && (
                <div className="mb-2 rounded border border-danger/40 bg-danger/10 px-2.5 py-1.5 text-[11px] text-danger whitespace-pre-wrap">
                  {errorText}
                </div>
              )}
              <div className="text-[10px] text-text-tertiary mb-1">步骤结果</div>
              <table className="w-full text-[11px] mb-2">
                <thead><tr className="text-text-tertiary"><th className="text-left py-1">步骤</th><th className="text-left py-1">类型</th><th className="text-left py-1">状态</th><th className="text-left py-1">消息</th></tr></thead>
                <tbody>
                  {results.map((s, i) => (
                    <tr key={s.stepId || i}>
                      <td className="py-0.5 pr-2">{stripAnsi(s.name)}</td>
                      {/* FIX-C11: stepType 数字映射成可读类型，未知类型回退原文 */}
                      <td className="py-0.5 pr-2">{STEP_TYPE_LABELS[Number(s.stepType)] ?? stripAnsi(s.stepType)}</td>
                      <td className="py-0.5 pr-2">{stripAnsi(s.status)}</td>
                      <td className="py-0.5 text-text-secondary">{stripAnsi(s.message)}</td>
                    </tr>
                  ))}
                  {results.length === 0 && <tr><td colSpan={4} className="py-1 text-text-tertiary">无步骤数据</td></tr>}
                </tbody>
              </table>
              <div className="text-[10px] text-text-tertiary mb-1">日志</div>
              {/* FIX-C11: 日志渲染前剥离 ANSI 颜色转义 */}
              <pre className="text-[11px] font-mono whitespace-pre-wrap max-h-56 overflow-auto rounded bg-bg p-3">{stripAnsi(row.log) || "（无日志）"}</pre>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}