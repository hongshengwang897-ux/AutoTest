// ---- 内嵌页面画布：截图 / 选中高亮 / 加载占位 / 选中元素面板 ----

import { Globe, Loader2, Plus, RefreshCw, X } from "lucide-react";
import type { MouseEvent } from "react";
import { manualActionLabels, type EmbeddedElement, type EmbeddedSnapshot, type ManualAction, type RecorderPhase } from "./types";

export function EmbeddedViewport({
  snapshot, phase, url, refreshingSnapshot, inspecting, selectedElement,
  onRefreshSnapshot, onViewportClick, onClearSelection,
  selectedAction, selectedValue, performing, onSelectAction, onSelectValue, onEmbeddedAction,
}: {
  snapshot: EmbeddedSnapshot | null;
  phase: RecorderPhase;
  url: string;
  refreshingSnapshot: boolean;
  inspecting: boolean;
  selectedElement: EmbeddedElement | null;
  onRefreshSnapshot: () => void;
  onViewportClick: (event: MouseEvent<HTMLImageElement>) => void;
  onClearSelection: () => void;
  selectedAction: ManualAction;
  selectedValue: string;
  performing: boolean;
  onSelectAction: (action: ManualAction) => void;
  onSelectValue: (value: string) => void;
  onEmbeddedAction: () => void;
}) {
  const statusText = refreshingSnapshot
    ? "刷新中..."
    : phase === "browsing" ? "可自由点击页面，操作不会记录"
      : phase === "paused" ? "录制已暂停"
        : inspecting ? "识别中..." : "点击页面元素进行选择";

  return (
    <div className="card overflow-hidden">
      <ViewportHeader
        snapshot={snapshot} url={url} statusText={statusText}
        refreshingSnapshot={refreshingSnapshot} onRefreshSnapshot={onRefreshSnapshot}
      />
      <div className="grid min-h-[520px] grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px]">
        <SnapshotCanvas snapshot={snapshot} selectedElement={selectedElement} onViewportClick={onViewportClick} />
        <SelectedElementPanel
          phase={phase} selectedElement={selectedElement} onClearSelection={onClearSelection}
          selectedAction={selectedAction} selectedValue={selectedValue} performing={performing}
          onSelectAction={onSelectAction} onSelectValue={onSelectValue} onEmbeddedAction={onEmbeddedAction}
        />
      </div>
    </div>
  );
}

function ViewportHeader({
  snapshot, url, statusText, refreshingSnapshot, onRefreshSnapshot,
}: {
  snapshot: EmbeddedSnapshot | null;
  url: string;
  statusText: string;
  refreshingSnapshot: boolean;
  onRefreshSnapshot: () => void;
}) {
  return (
    <div className="flex items-center justify-between border-b border-border/60 bg-bg-card/60 px-4 py-2.5">
      <div className="flex min-w-0 items-center gap-2">
        <Globe className="h-4 w-4 shrink-0 text-accent" />
        <span className="text-sm font-semibold">内嵌页面</span>
        <span className="truncate text-xs text-text-tertiary">{snapshot?.title || snapshot?.url || url}</span>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className="text-[11px] text-text-tertiary">{statusText}</span>
        <button
          type="button"
          onClick={onRefreshSnapshot}
          disabled={refreshingSnapshot}
          className="flex h-7 w-7 items-center justify-center rounded text-text-tertiary hover:bg-bg-elevated hover:text-text disabled:opacity-40"
          title="立即刷新内嵌页面"
          data-testid="refresh-recorder-snapshot"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshingSnapshot ? "animate-spin" : ""}`} />
        </button>
      </div>
    </div>
  );
}

function SnapshotCanvas({
  snapshot, selectedElement, onViewportClick,
}: {
  snapshot: EmbeddedSnapshot | null;
  selectedElement: EmbeddedElement | null;
  onViewportClick: (event: MouseEvent<HTMLImageElement>) => void;
}) {
  if (!snapshot) {
    return (
      <div className="flex min-h-[360px] items-start justify-center overflow-auto bg-[#0D1117] p-3">
        <div className="flex flex-1 items-center justify-center py-28 text-sm text-text-tertiary">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />正在加载页面画布...
        </div>
      </div>
    );
  }
  return (
    <div className="flex min-h-[360px] items-start justify-center overflow-auto bg-[#0D1117] p-3">
      <div className="relative w-full max-w-[1280px] leading-none">
        <img
          src={snapshot.image}
          alt="录制页面"
          onClick={onViewportClick}
          className="block h-auto w-full rounded border border-border/50 shadow-lg cursor-crosshair"
        />
        {selectedElement && (
          <span
            className="pointer-events-none absolute rounded border-2 border-accent bg-accent/10 shadow-[0_0_0_2px_rgba(59,130,246,0.2)]"
            style={{
              left: `${(selectedElement.bounds.x / snapshot.width) * 100}%`,
              top: `${(selectedElement.bounds.y / snapshot.height) * 100}%`,
              width: `${(selectedElement.bounds.width / snapshot.width) * 100}%`,
              height: `${(selectedElement.bounds.height / snapshot.height) * 100}%`,
            }}
          />
        )}
      </div>
    </div>
  );
}

function SelectedElementPanel({
  phase, selectedElement, onClearSelection, selectedAction, selectedValue, performing,
  onSelectAction, onSelectValue, onEmbeddedAction,
}: {
  phase: RecorderPhase;
  selectedElement: EmbeddedElement | null;
  onClearSelection: () => void;
  selectedAction: ManualAction;
  selectedValue: string;
  performing: boolean;
  onSelectAction: (action: ManualAction) => void;
  onSelectValue: (value: string) => void;
  onEmbeddedAction: () => void;
}) {
  return (
    <aside className="border-t border-border/60 bg-bg-card p-4 lg:border-l lg:border-t-0">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold">选中元素</h3>
        {selectedElement && <button onClick={onClearSelection} className="btn-ghost p-1 text-text-tertiary" title="清除选择"><X className="h-3.5 w-3.5" /></button>}
      </div>
      {selectedElement ? (
        <div className="space-y-3">
          <div className="rounded border border-accent/30 bg-accent/5 p-3">
            <div className="text-sm font-medium break-words">{selectedElement.target || selectedElement.tagName}</div>
            <code className="mt-1 block break-all text-[11px] text-text-tertiary">{selectedElement.selector}</code>
          </div>
          <div>
            <label className="mb-1 block text-xs text-text-tertiary">操作</label>
            <select value={selectedAction} onChange={(event) => onSelectAction(event.target.value as ManualAction)} className="input w-full">
              {Object.entries(manualActionLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          {(selectedAction === "fill" || selectedAction === "select") && (
            <div>
              <label className="mb-1 block text-xs text-text-tertiary">{selectedAction === "fill" ? "输入值" : "选项值"}</label>
              <input value={selectedValue} onChange={(event) => onSelectValue(event.target.value)} className="input w-full" placeholder="输入操作值" />
            </div>
          )}
          <button onClick={onEmbeddedAction} disabled={performing || !["browsing", "recording"].includes(phase)} className="btn-primary w-full">
            {performing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            {phase === "browsing" ? "执行（不记录）" : phase === "recording" ? "执行并记录" : "执行"}
          </button>
        </div>
      ) : (
        <div className="flex min-h-52 items-center justify-center text-center text-xs leading-5 text-text-tertiary">
          {phase === "recording" ? <>点击中间页面中的按钮、输入框或链接，<br />默认操作会自动记录为步骤。</> : phase === "paused" ? "录制已暂停，继续录制后可重新选取元素。" : "点击中间页面可自由操作（登录、导航等），操作不会记录为步骤；准备好后再点击「开始录制」。"}
        </div>
      )}
    </aside>
  );
}
