// ---- 录制器主控制器 Hook：装配各子 Hook，导出渲染所需的全部状态与回调 ----

import { useEffect, useState } from "react";
import { generatePlaywrightCode } from "./scriptGen";
import { useRecorderSession } from "./useRecorderSession";
import { useRecorderAuthState } from "./useRecorderAuthState";
import { useRecorderControls } from "./useRecorderControls";
import { useEmbeddedActions } from "./useEmbeddedActions";
import { useSaveElements } from "./useSaveElements";
import { useSaveCase } from "./useSaveCase";
import type { EmbeddedElement, EmbeddedSnapshot, ManualAction, RecorderPhase } from "./types";
import { writeClipboard } from "@/lib/clipboard";

export function useRecorderController() {
  const [url, setUrl] = useState("https://example.com");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [phase, setPhase] = useState<RecorderPhase>("idle");
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [autoSavedInfo, setAutoSavedInfo] = useState<{ host: string; cookies: number; origins: number } | null>(null);
  const [snapshotOverride, setSnapshotOverride] = useState<EmbeddedSnapshot | null>(null);
  const [selectedElement, setSelectedElement] = useState<EmbeddedElement | null>(null);
  const [selectedAction, setSelectedAction] = useState<ManualAction>("click");
  const [selectedValue, setSelectedValue] = useState("");
  const [inspecting, setInspecting] = useState(false);
  const [performing, setPerforming] = useState(false);
  const [cancellingVisit, setCancellingVisit] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const session = useRecorderSession({ sessionId, phase, setPhase, onAuthAutoSaved: setAutoSavedInfo });
  const { inlineAuthState, loadInlineAuthState } = useRecorderAuthState();
  const { savingElements, elementNotice, handleSaveElements } = useSaveElements(setError);
  const saveCase = useSaveCase({ url, steps: session.steps, setError });

  // 会话结束/切换时清掉内嵌操作产生的快照覆盖，回到轮询快照
  useEffect(() => {
    if (!sessionId || !["browsing", "recording", "paused"].includes(phase)) {
      setSnapshotOverride(null);
    }
  }, [sessionId, phase]);

  const snapshot = snapshotOverride ?? session.snapshot;
  const { handleViewportClick, handleEmbeddedAction } = useEmbeddedActions({
    session, sessionId, phase, snapshot, setSnapshot: setSnapshotOverride, setRawEvents: session.setRawEvents,
    setError, setInspecting, setPerforming, setSelectedElement, setSelectedValue, setSelectedAction,
    selectedElement, selectedAction, selectedValue, refreshSnapshot: session.refreshSnapshot,
  });
  const {
    handleVisit, handleCancelVisit, handleStartRecording, handleStop, handlePause, handleClear, handleDeleteStep,
  } = useRecorderControls({
    session, sessionId, setSessionId, url, setUrl, phase, setPhase, setCancellingVisit,
    setError, setAuthNotice, setAutoSavedInfo, setSelectedElement, setSelectedValue, loadInlineAuthState,
  });

  const generatedScript = generatePlaywrightCode(session.steps, url, inlineAuthState);
  const uniquePages = [...new Set(session.rawEvents.map((e) => e.pageUrl))];

  const handleCopyScript = async () => {
    if (await writeClipboard(generatedScript)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } else {
      setError("复制失败，请手动选择脚本内容");
    }
  };

  const handleExportFile = () => {
    const blob = new Blob([generatedScript], { type: "text/typescript" });
    const url_ = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url_;
    a.download = "recorded-test.spec.ts";
    a.click();
    URL.revokeObjectURL(url_);
  };

  return {
    url, setUrl, sessionId, phase, snapshot, selectedElement, selectedAction, selectedValue,
    setSelectedElement, setSelectedAction, setSelectedValue,
    inspecting, performing, cancellingVisit, copied, error,
    session, saveCase, generatedScript, uniquePages,
    savingElements, elementNotice, authNotice, autoSavedInfo,
    handleSaveElements, handleViewportClick, handleEmbeddedAction,
    handleVisit, handleCancelVisit, handleStartRecording, handleStop, handlePause, handleClear, handleDeleteStep,
    handleCopyScript, handleExportFile,
  };
}
