// ---- 录制中心头部：标题 / 状态文案 / 保存元素 / 元素库入口 ----

import { Sparkles, Tag } from "lucide-react";
import type { RecorderPhase } from "./types";

const STATUS_TEXT: Record<RecorderPhase, string> = {
  idle: "",
  connecting: "正在打开浏览器...",
  browsing: "🟢 浏览中 — 在内嵌页面中选择元素",
  recording: "🔴 录制中 — 您的操作将被捕获",
  paused: "⏸ 录制已暂停",
  stopped: "⏹ 录制已停止",
};

export function RecorderHeader({
  phase, stepsCount, savingElements, onSaveElements, onNavigateElements,
}: {
  phase: RecorderPhase;
  stepsCount: number;
  savingElements: boolean;
  onSaveElements: () => void;
  onNavigateElements: () => void;
}) {
  const statusText = STATUS_TEXT[phase];
  return (
    <div className="flex items-center justify-between">
      <div>
        <h1 className="text-xl font-bold mb-1">录制中心</h1>
        <p className="text-sm text-text-tertiary">
          {statusText || "真实浏览器录制，所见即所得"}
        </p>
      </div>
      <div className="flex items-center gap-2">
        {stepsCount > 0 && (
          <button onClick={onSaveElements} disabled={savingElements} className="btn-secondary text-xs">
            <Tag className="w-3.5 h-3.5" /> {savingElements ? "保存中..." : "保存元素"}
          </button>
        )}
        <button onClick={onNavigateElements} className="btn-secondary text-xs">
          <Sparkles className="w-3.5 h-3.5" /> 元素库
        </button>
      </div>
    </div>
  );
}
