import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

interface PopconfirmProps {
  title: string;
  /** 确认按钮文字，默认「确认」 */
  okText?: string;
  cancelText?: string;
  onConfirm: () => void;
  children: ReactNode;
}

/** 删除确认气泡（AutoTest a-popconfirm 风格）：点击触发元素弹出小气泡，确认后回调 */
export default function Popconfirm({ title, okText = "确认", cancelText = "取消", onConfirm, children }: PopconfirmProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    const update = () => {
      const el = wrapRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const bubbleH = 96; // 气泡估高（标题+按钮行）
      // 优先向下弹出；底部空间不足时翻转到触发元素上方，避免气泡超出视口"看不见"
      const openDown = r.bottom + 8 + bubbleH <= window.innerHeight;
      const top = openDown ? r.bottom + 8 : Math.max(8, r.top - bubbleH - 8);
      setPos({ top, left: Math.min(Math.max(8, r.left), window.innerWidth - 240) });
    };
    update();
    const onDocDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (wrapRef.current?.contains(t) || bubbleRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDocDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [open]);

  return (
    <span ref={wrapRef} className="inline-flex" onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}>
      {children}
      {open && pos && createPortal(
        <div ref={bubbleRef} style={{ top: pos.top, left: pos.left }} className="fixed z-[95] w-56 rounded-lg border border-border bg-bg-card p-3 shadow-xl animate-slide-up" role="dialog">
          <div className="text-xs text-text leading-5">{title}</div>
          <div className="mt-2.5 flex justify-end gap-2">
            <button onClick={() => setOpen(false)} className="rounded-md border border-border/60 bg-bg-elevated px-2.5 py-1 text-[11px] text-text-secondary hover:text-text">{cancelText}</button>
            <button onClick={() => { setOpen(false); onConfirm(); }} className="rounded-md bg-danger px-2.5 py-1 text-[11px] text-white hover:opacity-90">{okText}</button>
          </div>
        </div>,
        document.body
      )}
    </span>
  );
}
