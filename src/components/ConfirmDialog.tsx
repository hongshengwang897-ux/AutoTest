import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";

export interface ConfirmDialogOptions {
  title?: string;
  message: string;
  detail?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface ConfirmRequest extends ConfirmDialogOptions {
  id: number;
  resolve: (confirmed: boolean) => void;
}

let requestId = 0;
let activeRequest: ConfirmRequest | null = null;
const queue: ConfirmRequest[] = [];
const listeners = new Set<(request: ConfirmRequest | null) => void>();

function emit() {
  listeners.forEach((listener) => listener(activeRequest));
}

function showNext() {
  if (activeRequest || queue.length === 0) return;
  activeRequest = queue.shift() || null;
  emit();
}

export function confirmAction(options: string | ConfirmDialogOptions): Promise<boolean> {
  const normalized = typeof options === "string" ? { message: options } : options;
  return new Promise((resolve) => {
    queue.push({ id: ++requestId, danger: true, confirmLabel: "确认", cancelLabel: "取消", ...normalized, resolve });
    showNext();
  });
}

function finish(request: ConfirmRequest, confirmed: boolean) {
  if (activeRequest?.id !== request.id) return;
  activeRequest = null;
  request.resolve(confirmed);
  emit();
  showNext();
}

export default function ConfirmDialogHost() {
  const [request, setRequest] = useState<ConfirmRequest | null>(activeRequest);

  useEffect(() => {
    listeners.add(setRequest);
    setRequest(activeRequest);
    return () => { listeners.delete(setRequest); };
  }, []);

  if (!request) return null;

  return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px] animate-fade-in" role="dialog" aria-modal="true" aria-labelledby="global-confirm-title">
    <div className="w-full max-w-md rounded-xl border border-border bg-bg-card shadow-2xl animate-slide-up">
      <div className="px-5 py-3.5 border-b border-border/60"><h3 id="global-confirm-title" className="text-sm font-semibold text-text">{request.title || "请确认操作"}</h3></div>
      <div className="px-5 py-4">
        <div className="flex items-start gap-3">
          <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${request.danger ? "bg-danger/10 text-danger" : "bg-warning/10 text-warning"}`}><AlertTriangle className="h-4.5 w-4.5" /></div>
          <div className="min-w-0">
            <p className="break-words text-sm text-text-secondary">{request.message}</p>
            {request.detail && <p className={`mt-2 text-xs ${request.danger ? "text-danger" : "text-text-tertiary"}`}>{request.detail}</p>}
          </div>
        </div>
      </div>
      <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-border/60 bg-bg-elevated/30 rounded-b-xl">
        <button className="btn-secondary" autoFocus onClick={() => finish(request, false)}>{request.cancelLabel}</button>
        <button className={`btn-primary ${request.danger ? "!border-danger !bg-danger hover:!bg-danger/90" : ""}`} onClick={() => finish(request, true)}>{request.confirmLabel}</button>
      </div>
    </div>
  </div>;
}
