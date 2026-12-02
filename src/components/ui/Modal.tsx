import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { X } from "lucide-react";

interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** 内容区最大宽度，默认 max-w-xl */
  width?: string;
}

/** 统一弹窗：ESC/遮罩关闭、右上角关闭按钮、标准标题与 footer 结构 */
export default function Modal({ open, title, onClose, children, footer, width = "max-w-xl" }: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px] animate-fade-in"
      role="dialog" aria-modal="true" aria-label={title}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={panelRef}
        className={`w-full ${width} max-h-[90vh] rounded-xl border border-border bg-bg-card shadow-2xl flex flex-col animate-slide-up`}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border/60 shrink-0">
          <h3 className="text-sm font-semibold text-text">{title}</h3>
          <button onClick={onClose} aria-label="关闭" className="rounded p-1 text-text-tertiary hover:bg-bg-elevated hover:text-text transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-auto px-5 py-4">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-border/60 shrink-0 bg-bg-elevated/30 rounded-b-xl">{footer}</div>}
      </div>
    </div>
  );
}
