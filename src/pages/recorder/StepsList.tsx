// ---- 录制步骤列表：步骤行 / 删除 / 清空 / 空状态 ----

import { ArrowDown, CheckCircle, Eye, Filter, Globe, Keyboard, MousePointerClick, Trash2 } from "lucide-react";
import type { RecordedStep } from "@/types";
import type { RecorderPhase } from "./types";

const actionIcons: Record<string, typeof MousePointerClick> = {
  click: MousePointerClick, fill: Keyboard, select: Filter, hover: MousePointerClick,
  check: CheckCircle, uncheck: CheckCircle, navigate: Globe, assert: Eye, scroll: ArrowDown,
};
const actionLabels: Record<string, string> = {
  click: "点击", fill: "输入", select: "选择", hover: "悬停",
  check: "勾选", uncheck: "取消勾选", navigate: "导航", assert: "断言", scroll: "滚动",
};

export function StepsList({
  steps, phase, onClear, onDeleteStep,
}: {
  steps: RecordedStep[];
  phase: RecorderPhase;
  onClear: () => void;
  onDeleteStep: (step: RecordedStep) => void;
}) {
  return (
    <div className="card p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold">录制步骤 ({steps.length})</h3>
        <div className="flex items-center gap-1">
          {steps.length > 0 && phase !== "recording" && (
            <button onClick={onClear} className="btn-ghost p-1.5 text-text-tertiary" title="清空">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {steps.length === 0 ? <EmptySteps phase={phase} /> : (
        <div className="space-y-1 max-h-[500px] overflow-auto">
          {steps.map((step, i) => (
            <StepRow key={step.id || i} step={step} index={i} onDelete={onDeleteStep} />
          ))}
        </div>
      )}
    </div>
  );
}

function EmptySteps({ phase }: { phase: RecorderPhase }) {
  return (
    <div className="text-center py-12 text-text-tertiary">
      <MousePointerClick className="w-8 h-8 mx-auto mb-3 opacity-30" />
      <p className="text-sm">
        {phase === "recording" ? "等待操作..." : phase === "browsing" ? "自由浏览中，点击「开始录制」后操作将被记录" : "先点击「访问」打开页面"}
      </p>
      <p className="text-xs mt-1 opacity-60">点击、输入、导航等操作将被实时捕获</p>
    </div>
  );
}

function StepRow({ step, index, onDelete }: { step: RecordedStep; index: number; onDelete: (step: RecordedStep) => void }) {
  const Icon = actionIcons[step.action] || MousePointerClick;
  const label = actionLabels[step.action] || step.action;
  return (
    <div data-event-id={step.id} className="flex items-start gap-3 p-2 rounded hover:bg-bg-elevated/50 transition-colors group">
      <span className="w-5 h-5 rounded bg-bg-elevated flex items-center justify-center shrink-0 mt-0.5">
        <Icon className="w-3 h-3 text-accent" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-bg-elevated text-text-secondary">
            {label}
          </span>
          <span className="text-sm text-text truncate">{step.target || step.selector}</span>
        </div>
        {step.selector && (
          <code className="text-xs text-text-tertiary mt-0.5 block truncate">{step.selector}</code>
        )}
        {step.value && (
          <span className="text-xs text-accent mt-0.5 block truncate">值: {step.value}</span>
        )}
      </div>
      <button
        type="button"
        onClick={() => onDelete(step)}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-text-tertiary opacity-70 hover:bg-danger/10 hover:text-danger group-hover:opacity-100"
        title="删除步骤"
        aria-label={`删除步骤 ${index + 1}`}
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
