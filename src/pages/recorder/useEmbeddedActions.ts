// ---- 内嵌页面交互 Hook：画布点击识别 / 手动执行操作 ----

import type { Dispatch, MouseEvent, SetStateAction } from "react";
import { post } from "@/api/client";
import { API } from "@/api/endpoints";
import { mergeRawEvents } from "./scriptGen";
import type { EmbeddedElement, EmbeddedSnapshot, ManualAction, RawEvent, RecorderPhase } from "./types";
import type { useRecorderSession } from "./useRecorderSession";

type Session = ReturnType<typeof useRecorderSession>;

export interface EmbeddedActionArgs {
  session: Session;
  sessionId: string | null;
  phase: RecorderPhase;
  snapshot: EmbeddedSnapshot | null;
  setSnapshot: (snapshot: EmbeddedSnapshot | null) => void;
  setRawEvents: Dispatch<SetStateAction<RawEvent[]>>;
  setError: (error: string | null) => void;
  setInspecting: Dispatch<SetStateAction<boolean>>;
  setPerforming: Dispatch<SetStateAction<boolean>>;
  setSelectedElement: Dispatch<SetStateAction<EmbeddedElement | null>>;
  setSelectedValue: Dispatch<SetStateAction<string>>;
  setSelectedAction: Dispatch<SetStateAction<ManualAction>>;
  selectedElement: EmbeddedElement | null;
  selectedAction: ManualAction;
  selectedValue: string;
  refreshSnapshot: (showLoading?: boolean) => Promise<void>;
}

export function useEmbeddedActions({
  session, sessionId, phase, snapshot, setSnapshot, setRawEvents, setError,
  setInspecting, setPerforming, setSelectedElement, setSelectedValue, setSelectedAction,
  selectedElement, selectedAction, selectedValue, refreshSnapshot,
}: EmbeddedActionArgs) {
  const executeEmbeddedAction = async (element: EmbeddedElement, action: ManualAction, value: string) => {
    if (!sessionId || !["browsing", "recording"].includes(phase)) return;
    const isBrowsing = phase === "browsing";
    setPerforming(true);
    const endpoint = isBrowsing ? API.recorder.browseAction(sessionId) : API.recorder.action(sessionId);
    const payload = {
      action,
      selector: element.selector,
      value,
      ...(isBrowsing ? {} : { target: element.target, tagName: element.tagName }),
      x: element.bounds.x + element.bounds.width / 2,
      y: element.bounds.y + element.bounds.height / 2,
    };
    const res = await post<{ event?: RawEvent; snapshot: EmbeddedSnapshot | null }>(endpoint, payload, { timeout: 45000 });
    setPerforming(false);
    if (!res.ok) { setError(res.error || "页面操作失败"); return; }
    if (res.data?.event) setRawEvents((previous) => mergeRawEvents(previous, [res.data.event!]));
    if (res.data.snapshot) {
      session.snapshotAppliedRef.current = session.snapshotRequestRef.current;
      setSnapshot(res.data.snapshot);
    }
    setError(null);
    void refreshSnapshot(true);
  };

  const handleViewportClick = async (event: MouseEvent<HTMLImageElement>) => {
    if (!sessionId || !snapshot || !["browsing", "recording"].includes(phase)) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * snapshot.width;
    const y = ((event.clientY - rect.top) / rect.height) * snapshot.height;
    setInspecting(true);
    const res = await post<{ element: EmbeddedElement | null }>(API.recorder.inspect(sessionId), { x, y });
    setInspecting(false);
    if (!res.ok) { setError(res.error || "元素识别失败"); return; }
    if (!res.data.element) { setSelectedElement(null); setError("当前位置没有可识别元素"); return; }
    const element = res.data.element;
    const action: ManualAction = element.type === "input" || element.tagName === "textarea"
      ? "fill"
      : element.type === "select" || element.tagName === "select"
        ? "select"
        : element.type === "checkbox"
          ? "check"
          : "click";
    setSelectedElement(element);
    setSelectedValue(element.value || "");
    setSelectedAction(action);
    setError(null);
    // 录制阶段自动执行并记录。浏览阶段仅对点击型元素自动执行（登录/导航更顺畅），
    // 输入框/下拉框只选中，等用户填好值后通过右侧面板手动执行，避免误清空。
    const clickType = element.type !== "input" && element.type !== "select" && element.tagName !== "textarea";
    if (phase === "recording" || (phase === "browsing" && clickType)) {
      await executeEmbeddedAction(element, action, element.value || "");
    }
  };

  const handleEmbeddedAction = async () => {
    if (!sessionId || !selectedElement) return;
    if (!["browsing", "recording"].includes(phase)) { setError("请先访问页面后再操作"); return; }
    await executeEmbeddedAction(selectedElement, selectedAction, selectedValue);
  };

  return { handleViewportClick, handleEmbeddedAction };
}
