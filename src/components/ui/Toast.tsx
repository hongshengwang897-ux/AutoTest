import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { CheckCircle2, XCircle, Info, AlertTriangle } from "lucide-react";

export type ToastType = "success" | "error" | "info" | "warning";
interface ToastItem { id: number; type: ToastType; text: string; }

let seq = 0;
const listeners = new Set<(t: ToastItem | null) => void>();
let current: ToastItem | null = null;

/** 命令式 toast：toast.success("已保存") / toast.error("失败原因") / toast.info / toast.warning */
export const toast = {
  push(type: ToastType, text: string, duration = 2800) {
    if (current) { current = null; listeners.forEach((l) => l(null)); }
    const item = { id: ++seq, type, text };
    current = item;
    listeners.forEach((l) => l(item));
    setTimeout(() => {
      if (current?.id === item.id) { current = null; listeners.forEach((l) => l(null)); }
    }, duration);
  },
  success: (text: string, duration?: number) => toast.push("success", text, duration),
  error: (text: string, duration?: number) => toast.push("error", text, 4000),
  info: (text: string, duration?: number) => toast.push("info", text, duration),
  warning: (text: string, duration?: number) => toast.push("warning", text, 3600),
};

const STYLE: Record<ToastType, { icon: ReactNode; cls: string }> = {
  success: { icon: <CheckCircle2 className="w-4 h-4 text-success shrink-0" />, cls: "border-success/40" },
  error: { icon: <XCircle className="w-4 h-4 text-danger shrink-0" />, cls: "border-danger/40" },
  info: { icon: <Info className="w-4 h-4 text-accent shrink-0" />, cls: "border-accent/40" },
  warning: { icon: <AlertTriangle className="w-4 h-4 text-warning shrink-0" />, cls: "border-warning/40" },
};

/** 全局 Toast 宿主：App 挂载一次即可，替代各页面手写 flash 消息 */
export default function ToastHost() {
  const [item, setItem] = useState<ToastItem | null>(current);
  const timer = useRef<number>(0);

  useEffect(() => {
    const listener = (t: ToastItem | null) => setItem(t);
    listeners.add(listener);
    return () => { listeners.delete(listener); window.clearTimeout(timer.current); };
  }, []);

  useEffect(() => {
    if (item) { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setItem(null), 3600); }
  }, [item?.id]);

  if (!item) return null;
  const s = STYLE[item.type];
  return (
    <div className="fixed left-1/2 top-[15%] -translate-x-1/2 z-[90] flex flex-col items-center gap-2 pointer-events-none" role="status" aria-live="polite">
      <div className={`pointer-events-auto flex items-center gap-2.5 max-w-md px-4 py-3 rounded-lg border ${s.cls} bg-bg-card shadow-xl animate-slide-up`}>
        {s.icon}
        <span className="text-sm text-text leading-5">{item.text}</span>
      </div>
    </div>
  );
}
