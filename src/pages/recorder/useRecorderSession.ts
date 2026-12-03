// ---- 录制会话状态 Hook：轮询事件 / 快照 / 派生步骤 ----

import { useCallback, useEffect, useRef, useState } from "react";
import type { RecordedStep } from "@/types";
import { get } from "@/api/client";
import { API } from "@/api/endpoints";
import { mergeRawEvents, rawToStep } from "./scriptGen";
import type { EmbeddedSnapshot, RawEvent, RecorderPhase } from "./types";

export interface RecorderSession {
  sessionId: string | null;
  phase: RecorderPhase;
  setPhase: (phase: RecorderPhase) => void;
  onAuthAutoSaved?: (info: { host: string; cookies: number; origins: number }) => void;
}

const SNAPSHOT_PHASES = ["browsing", "recording", "paused"];

export function useRecorderSession({ sessionId, phase, setPhase, onAuthAutoSaved }: RecorderSession) {
  const [rawEvents, setRawEvents] = useState<RawEvent[]>([]);
  const [steps, setSteps] = useState<RecordedStep[]>([]);
  const [snapshot, setSnapshot] = useState<EmbeddedSnapshot | null>(null);
  const [refreshingSnapshot, setRefreshingSnapshot] = useState(false);

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastEventTsRef = useRef<number>(0);
  const deletedEventIdsRef = useRef<Set<string>>(new Set());
  const snapshotRequestRef = useRef(0);
  const snapshotAppliedRef = useRef(0);
  const authAutoSavedRef = useRef(onAuthAutoSaved);
  authAutoSavedRef.current = onAuthAutoSaved;

  const refreshSnapshot = useCallback(
    async (showLoading = false) => {
      if (!sessionId || !SNAPSHOT_PHASES.includes(phase)) return;
      const requestId = ++snapshotRequestRef.current;
      if (showLoading) setRefreshingSnapshot(true);
      const res = await get<EmbeddedSnapshot>(API.recorder.snapshot(sessionId), {
        timeout: 15000,
        params: { timestamp: Date.now() },
      });
      if (res.ok && requestId > snapshotAppliedRef.current) {
        snapshotAppliedRef.current = requestId;
        setSnapshot(res.data);
        if (res.data.authAutoSaved) authAutoSavedRef.current?.(res.data.authAutoSaved);
      }
      if (showLoading) setRefreshingSnapshot(false);
    },
    [phase, sessionId],
  );

  // 轮询录制事件（仅在 recording 阶段）
  useEffect(() => {
    if (phase !== "recording" || !sessionId) return;

    const poll = async () => {
      try {
        const res = await get<{ events: RawEvent[]; status: string }>(
          API.recorder.events(sessionId),
          { params: { since: lastEventTsRef.current || undefined } },
        );
        if (!res.ok) return;
        const newEvents = res.data.events.filter((event) => !deletedEventIdsRef.current.has(event.id));
        if (newEvents.length > 0) {
          setRawEvents((prev) => mergeRawEvents(prev, newEvents));
          const maxTs = Math.max(...newEvents.map((e) => Date.parse(e.timestamp)));
          if (maxTs > lastEventTsRef.current) lastEventTsRef.current = maxTs;
        }
      } catch {}
    };

    poll();
    pollRef.current = setInterval(poll, 800);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [phase, sessionId]);

  // 内嵌页面画布：截图来自同一个 Playwright 会话，不受目标站点 iframe 限制。
  useEffect(() => {
    if (!sessionId || !SNAPSHOT_PHASES.includes(phase)) {
      snapshotAppliedRef.current = ++snapshotRequestRef.current;
      setSnapshot(null);
      return;
    }
    void refreshSnapshot();
    const timer = setInterval(() => void refreshSnapshot(), phase === "recording" ? 700 : 1200);
    return () => clearInterval(timer);
  }, [phase, refreshSnapshot, sessionId]);

  // raw → steps（去重 fill/select）
  useEffect(() => {
    const merged: RecordedStep[] = [];
    const seen: Record<string, number> = {};
    for (const evt of rawEvents) {
      if (evt.action === "scroll" && !evt.selector) continue;
      if (evt.action === "fill" || evt.action === "select") {
        const key = `${evt.action}:${evt.selector}`;
        const prevIdx = seen[key];
        if (prevIdx !== undefined && merged[prevIdx]) {
          merged[prevIdx] = rawToStep(evt);
          continue;
        }
        seen[key] = merged.length;
      }
      merged.push(rawToStep(evt));
    }
    setSteps(merged);
  }, [rawEvents]);

  return {
    rawEvents,
    setRawEvents,
    steps,
    setSteps,
    snapshot,
    setSnapshot,
    refreshingSnapshot,
    refreshSnapshot,
    deletedEventIdsRef,
    lastEventTsRef,
    pollRef,
    snapshotRequestRef,
    snapshotAppliedRef,
    clearDeletedEvents: () => deletedEventIdsRef.current.clear(),
    resetEventCursor: () => { lastEventTsRef.current = 0; },
  };
}
