// ---- URL 输入 / 录制控制按钮 / 错误与登录态提示 ----

import { Circle, ExternalLink, Globe, Loader2, Pause, Play, Square, X } from "lucide-react";
import type { RecorderPhase } from "./types";

export function RecorderUrlBar({
  url, onUrlChange, phase, sessionId, cancellingVisit,
  onVisit, onStartRecording, onCancelVisit, onPause, onStop, error, authNotice, autoSavedInfo,
}: {
  url: string;
  onUrlChange: (value: string) => void;
  phase: RecorderPhase;
  sessionId: string | null;
  cancellingVisit: boolean;
  onVisit: () => void;
  onStartRecording: () => void;
  onCancelVisit: () => void;
  onPause: () => void;
  onStop: () => void;
  error: string | null;
  authNotice: string | null;
  autoSavedInfo: { host: string; cookies: number; origins: number } | null;
}) {
  return (
    <div className="card p-4">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2 bg-bg-elevated rounded-lg px-3 py-2 flex-1">
          <Globe className="w-4 h-4 text-text-tertiary shrink-0" />
          <input
            type="text"
            value={url}
            onChange={(e) => onUrlChange(e.target.value)}
            placeholder="https://example.com"
            disabled={phase !== "idle" && phase !== "stopped"}
            className="bg-transparent text-sm outline-none flex-1 text-text placeholder:text-text-tertiary"
          />
        </div>

        <UrlBarActions
          phase={phase} sessionId={sessionId} cancellingVisit={cancellingVisit}
          onVisit={onVisit} onStartRecording={onStartRecording} onCancelVisit={onCancelVisit}
          onPause={onPause} onStop={onStop}
        />
      </div>

      <UrlBarMessages
        phase={phase} error={error} authNotice={authNotice} autoSavedInfo={autoSavedInfo}
      />
    </div>
  );
}

function UrlBarActions({
  phase, sessionId, cancellingVisit, onVisit, onStartRecording, onCancelVisit, onPause, onStop,
}: {
  phase: RecorderPhase;
  sessionId: string | null;
  cancellingVisit: boolean;
  onVisit: () => void;
  onStartRecording: () => void;
  onCancelVisit: () => void;
  onPause: () => void;
  onStop: () => void;
}) {
  return (
    <>
      {phase === "connecting" && (
        <button disabled className="btn-secondary min-w-[100px] opacity-60">
          <Loader2 className="w-4 h-4 animate-spin" /> 打开中...
        </button>
      )}

      {(phase === "idle" || phase === "stopped") && (
        <button onClick={onVisit} className="btn-secondary min-w-[100px]">
          <ExternalLink className="w-4 h-4" /> 访问
        </button>
      )}

      {phase === "browsing" && (
        <button onClick={onStartRecording} className="btn-primary min-w-[120px]">
          <Circle className="w-4 h-4 text-danger" fill="currentColor" />
          开始录制
        </button>
      )}

      {sessionId && ["browsing", "recording", "paused"].includes(phase) && (
        <button
          type="button"
          onClick={onCancelVisit}
          disabled={phase !== "browsing" || cancellingVisit}
          className="btn-secondary min-w-[108px] disabled:cursor-not-allowed disabled:opacity-40"
          title={phase === "browsing" ? "关闭当前访问页面" : "录制开始后不能取消访问"}
          data-testid="cancel-recorder-visit"
        >
          {cancellingVisit ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />}
          {cancellingVisit ? "取消中" : "取消访问"}
        </button>
      )}

      {(phase === "recording" || phase === "paused") && (
        <>
          <button onClick={onPause} className="btn-secondary">
            {phase === "paused" ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
            {phase === "paused" ? "继续" : "暂停"}
          </button>
          <button onClick={onStop} className="btn-primary bg-danger hover:bg-danger/80 border-danger min-w-[100px]">
            <Square className="w-4 h-4" fill="currentColor" /> 停止
          </button>
        </>
      )}
    </>
  );
}

function UrlBarMessages({
  phase, error, authNotice, autoSavedInfo,
}: {
  phase: RecorderPhase;
  error: string | null;
  authNotice: string | null;
  autoSavedInfo: { host: string; cookies: number; origins: number } | null;
}) {
  return (
    <>
      {error && (
        <p className={`text-xs mt-2 ${phase === 'browsing' ? 'text-warning' : 'text-danger'}`}>
          {phase === 'browsing' ? '⚠️ ' : '❌ '}{error}
        </p>
      )}
      {(authNotice || autoSavedInfo) && (
        <p className="text-xs mt-2 text-success">
          {autoSavedInfo
            ? `✓ 已自动保存 ${autoSavedInfo.host} 的登录态（${autoSavedInfo.cookies} 个 Cookie），后续访问与执行用例将自动复用`
            : authNotice}
        </p>
      )}
      {phase === "browsing" && (
        <p className="text-xs text-text-tertiary mt-2">
          💡 页面已加载。可直接在中间画布点击页面自由操作（如登录、跳转），这些操作不会被记录；登录态变化会自动保存，准备好后点击「开始录制」。
        </p>
      )}
      {phase === "recording" && (
        <p className="text-xs text-text-tertiary mt-2">
          🔴 正在录制您的每一步操作。点击、输入、导航等都会被实时捕获。
        </p>
      )}
    </>
  );
}
