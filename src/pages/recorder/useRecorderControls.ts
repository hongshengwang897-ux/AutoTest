// ---- 录制流程控制 Hook：访问 / 取消 / 开始 / 停止 / 暂停 / 清空 / 删除步骤 ----

import type { Dispatch, SetStateAction } from "react";
import type { RecordedStep } from "@/types";
import { post } from "@/api/client";
import { API } from "@/api/endpoints";
import { mergeRawEvents } from "./scriptGen";
import { normalizeRecorderUrl } from "./urlUtils";
import type { EmbeddedElement, EmbeddedSnapshot, RawEvent, RecorderPhase } from "./types";
import type { useRecorderSession } from "./useRecorderSession";

type Session = ReturnType<typeof useRecorderSession>;

export interface RecorderControlArgs {
  session: Session;
  sessionId: string | null;
  setSessionId: (id: string | null) => void;
  url: string;
  setUrl: (url: string) => void;
  phase: RecorderPhase;
  setPhase: (phase: RecorderPhase) => void;
  setCancellingVisit: Dispatch<SetStateAction<boolean>>;
  setError: (error: string | null) => void;
  setAuthNotice: (notice: string | null) => void;
  setAutoSavedInfo: (info: { host: string; cookies: number; origins: number } | null) => void;
  setSelectedElement: (element: EmbeddedElement | null) => void;
  setSelectedValue: (value: string) => void;
  loadInlineAuthState: (targetUrl: string) => void;
}

export function useRecorderControls({
  session, sessionId, setSessionId, url, setUrl, phase, setPhase, setCancellingVisit,
  setError, setAuthNotice, setAutoSavedInfo, setSelectedElement, setSelectedValue, loadInlineAuthState,
}: RecorderControlArgs) {
  const { setRawEvents, setSteps, setSnapshot, deletedEventIdsRef, lastEventTsRef, pollRef, rawEvents, clearDeletedEvents, resetEventCursor } = session;

  const handleVisit = async () => {
    setError(null);
    setPhase("connecting");

    const { url: normalizedUrl, ok } = normalizeRecorderUrl(url);
    if (!ok) {
      setError("请输入要访问的 URL");
      setPhase("idle");
      return;
    }
    if (normalizedUrl !== url) setUrl(normalizedUrl);

    const res = await post<{ sessionId: string; status: string; warning?: string; authRestored?: boolean }>(API.recorder.visit, {
      url: normalizedUrl,
      headless: true,
    }, { timeout: 45000 });

    if (!res.ok) {
      setError(res.error || "访问失败");
      setPhase("idle");
      return;
    }

    setSessionId(res.data.sessionId);
    setAuthNotice(res.data.authRestored ? "已自动恢复该站点的登录态，登录态变化将自动保存" : "登录态变化后将自动保存");
    setAutoSavedInfo(null);
    // 异步拉取登录态用于导出脚本内联（失败不影响录制）
    void loadInlineAuthState(normalizedUrl);
    setSelectedElement(null);
    setSnapshot(null);
    if (res.data.warning) setError(res.data.warning);
    setPhase("browsing");
  };

  const handleCancelVisit = async () => {
    if (!sessionId || phase !== "browsing") return;
    setCancellingVisit(true);
    setError(null);
    const res = await post<{ status: string }>(API.recorder.close(sessionId));
    setCancellingVisit(false);
    if (!res.ok) { setError(res.error || "取消访问失败"); return; }
    setSessionId(null);
    setSnapshot(null);
    setSelectedElement(null);
    setSelectedValue("");
    setPhase("idle");
  };

  const handleStartRecording = async () => {
    if (!sessionId) return;
    setError(null);

    const res = await post<{ status: string }>(API.recorder.start(sessionId));
    if (!res.ok) {
      setError(res.error || "启动录制失败");
      return;
    }

    setRawEvents([]);
    setSteps([]);
    setSelectedElement(null);
    setSelectedValue("");
    clearDeletedEvents();
    resetEventCursor();
    setPhase("recording");
  };

  const handleStop = async () => {
    if (pollRef.current) clearInterval(pollRef.current);

    if (sessionId) {
      try {
        const res = await post<{ events: RawEvent[] }>(API.recorder.stop(sessionId));
        if (res.ok && res.data.events.length > 0) {
          const availableEvents = res.data.events.filter((event) => !deletedEventIdsRef.current.has(event.id));
          setRawEvents((prev) => mergeRawEvents(prev, availableEvents));
        } else if (!res.ok) {
          setError(res.error || "停止录制失败，本次录制的事件可能未保存");
        }
      } catch {
        setError("停止录制失败，请检查 API 服务后重试");
      }
      // 关闭浏览器
      post(API.recorder.close(sessionId)).catch(() => {});
    }

    setPhase("stopped");
  };

  const handlePause = async () => {
    if (!sessionId) return;
    const pausing = phase === "recording";
    const res = await post<{ status: string }>(pausing ? API.recorder.pause(sessionId) : API.recorder.resume(sessionId));
    if (res.ok) {
      setPhase(pausing ? "paused" : "recording");
    }
    else setError(res.error || (pausing ? "暂停失败" : "继续录制失败"));
  };

  const handleClear = () => {
    rawEvents.forEach((event) => deletedEventIdsRef.current.add(event.id));
    setSteps([]);
    setRawEvents([]);
    lastEventTsRef.current = 0;
  };

  const handleDeleteStep = (step: RecordedStep) => {
    const matchingIds = rawEvents
      .filter((event) => event.id === step.id || ((step.action === "fill" || step.action === "select") && event.action === step.action && event.selector === step.selector))
      .map((event) => event.id);
    matchingIds.forEach((id) => deletedEventIdsRef.current.add(id));
    setRawEvents((current) => current.filter((event) => !matchingIds.includes(event.id)));
  };

  return { handleVisit, handleCancelVisit, handleStartRecording, handleStop, handlePause, handleClear, handleDeleteStep };
}
