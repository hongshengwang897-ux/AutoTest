// ---- 录制器共享类型 / 常量（从 Recorder.tsx 抽出，保持行为不变）----

export interface RawEvent {
  id: string;
  timestamp: string;
  action: string;
  target: string;
  selector: string;
  selectorType?: string;
  value?: string;
  tagName?: string;
  pageUrl: string;
}

export interface EmbeddedElement {
  selector: string;
  selectorType: "css";
  target: string;
  tagName: string;
  type: string;
  value: string;
  bounds: { x: number; y: number; width: number; height: number };
}

export interface EmbeddedSnapshot {
  image: string;
  width: number;
  height: number;
  url: string;
  title: string;
  authAutoSaved?: { host: string; cookies: number; origins: number };
}

export type RecorderPhase = "idle" | "connecting" | "browsing" | "recording" | "paused" | "stopped";

export type ManualAction = "click" | "fill" | "select" | "hover" | "check" | "uncheck" | "assert";

export const manualActionLabels: Record<ManualAction, string> = {
  click: "点击",
  fill: "输入",
  select: "选择",
  hover: "悬停",
  check: "勾选",
  uncheck: "取消勾选",
  assert: "断言可见",
};
