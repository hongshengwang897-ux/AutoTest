import type { ReactNode } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

const inputCls = "w-full bg-bg-elevated border border-border/60 rounded-lg px-3 py-2 text-xs text-text outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent/30 placeholder:text-text-tertiary/60 disabled:opacity-50";

interface FieldProps {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  className?: string;
  children: ReactNode;
}

/** 统一表单字段：label + 控件 + 描述/错误 */
export function Field({ label, hint, error, required, className = "", children }: FieldProps) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 flex items-center gap-1 text-xs font-medium text-text-secondary">
        {label}
        {required && <span className="text-danger">*</span>}
      </span>
      {children}
      {error ? (
        <span className="mt-1 flex items-center gap-1 text-[11px] text-danger"><AlertCircle className="w-3 h-3" />{error}</span>
      ) : hint ? (
        <span className="mt-1 block text-[11px] text-text-tertiary">{hint}</span>
      ) : null}
    </label>
  );
}

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn(inputCls, props.className)} />;
}

export function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cn(inputCls, "font-mono", props.className)} />;
}

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cn(inputCls, props.className)} />;
}

export function Checkbox({ label, ...props }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="inline-flex items-center gap-2 cursor-pointer select-none">
      <input type="checkbox" {...props} className="w-3.5 h-3.5 accent-accent" />
      <span className="text-xs text-text-secondary">{label}</span>
    </label>
  );
}

/** 开关（AutoTest a-switch 风格） */
export function Switch({ checked, onChange, disabled }: { checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
        checked ? "bg-accent" : "bg-border"
      }`}
    >
      <span
        className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
          checked ? "translate-x-[1.125rem]" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

/** 统一主/次按钮（含 loading 态） */
export function Button({ variant = "primary", loading, children, className = "", ...props }:
  { variant?: "primary" | "secondary" | "danger"; loading?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const base = "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium transition-all disabled:opacity-50 disabled:cursor-not-allowed";
  const style = {
    primary: "bg-accent text-white hover:bg-accent-hover shadow-sm",
    secondary: "bg-bg-elevated border border-border/60 text-text-secondary hover:text-text hover:border-border",
    danger: "bg-danger/10 text-danger border border-danger/30 hover:bg-danger/20",
  }[variant];
  return (
    <button {...props} disabled={loading || props.disabled} className={`${base} ${style} ${className}`}>
      {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
      {children}
    </button>
  );
}

/** 页面标题行：标题 + 计数 + 右侧操作区 */
export function PageHeader({ title, count, actions }: { title: string; count?: number; actions?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 shrink-0">
      <h2 className="text-sm font-semibold text-text shrink-0">
        {title}
        {count !== undefined && <span className="ml-1.5 text-[10px] font-normal text-text-tertiary">({count})</span>}
      </h2>
      {/* 操作区放不下时整体换行，子元素不压缩（避免按钮被挤成竖排） */}
      {actions ? <div className="flex flex-wrap items-center gap-2 min-w-0">{actions}</div> : null}
    </div>
  );
}
