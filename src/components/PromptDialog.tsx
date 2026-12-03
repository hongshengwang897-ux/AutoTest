import { useEffect, useState } from "react";
import { X } from "lucide-react";

interface PromptOptions {
  title: string;
  label?: string;
  placeholder?: string;
  initialValue?: string;
  confirmLabel?: string;
}

interface PromptRequest extends PromptOptions {
  id: number;
  resolve: (value: string | null) => void;
}

let requestId = 0;
let activeRequest: PromptRequest | null = null;
const listeners = new Set<(request: PromptRequest | null) => void>();

export function promptAction(options: PromptOptions): Promise<string | null> {
  if (activeRequest) activeRequest.resolve(null);
  return new Promise((resolve) => {
    activeRequest = { id: ++requestId, confirmLabel: "确定", ...options, resolve };
    listeners.forEach((listener) => listener(activeRequest));
  });
}

function finish(request: PromptRequest, value: string | null) {
  if (activeRequest?.id !== request.id) return;
  activeRequest = null;
  request.resolve(value);
  listeners.forEach((listener) => listener(null));
}

/** 全局输入弹窗 — 与平台 Modal 风格一致：标题栏 + 关闭按钮 + 标准输入与 footer */
export default function PromptDialogHost() {
  const [request, setRequest] = useState<PromptRequest | null>(activeRequest);
  const [value, setValue] = useState("");

  useEffect(() => {
    listeners.add(setRequest);
    return () => { listeners.delete(setRequest); };
  }, []);

  useEffect(() => { setValue(request?.initialValue || ""); }, [request?.id]);

  if (!request) return null;
  const submit = () => {
    const normalized = value.trim();
    if (normalized) finish(request, normalized);
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px] animate-fade-in" role="dialog" aria-modal="true" aria-labelledby="global-prompt-title">
      <div className="w-full max-w-md rounded-xl border border-border bg-bg-card shadow-2xl animate-slide-up">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border/60">
          <h3 id="global-prompt-title" className="text-sm font-semibold text-text">{request.title}</h3>
          <button onClick={() => finish(request, null)} aria-label="关闭" className="rounded p-1 text-text-tertiary hover:bg-bg-elevated hover:text-text transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="px-5 py-4">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-text-secondary">{request.label || "名称"}</span>
            <input
              className="input w-full" autoFocus value={value}
              placeholder={request.placeholder}
              onChange={(event) => setValue(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter") submit(); }}
            />
          </label>
        </div>
        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-border/60 bg-bg-elevated/30 rounded-b-xl">
          <button className="btn-secondary" onClick={() => finish(request, null)}>取消</button>
          <button className="btn-primary" disabled={!value.trim()} onClick={submit}>{request.confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}
