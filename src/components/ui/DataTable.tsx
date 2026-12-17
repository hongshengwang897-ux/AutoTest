import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight, Loader2, Inbox } from "lucide-react";

export interface Column<T> {
  key: string;
  title: string;
  width?: string;
  align?: "left" | "center" | "right";
  render?: (row: T) => ReactNode;
}

interface DataTableProps<T extends { id: string }> {
  columns: Column<T>[];
  rows: T[];
  loading?: boolean;
  emptyText?: string;
  emptyHint?: string;
  rowActions?: (row: T) => ReactNode;
  /** 操作列宽度（默认 w-28；操作项较多时传更宽值，如 w-56） */
  rowActionsWidth?: string;
  onRowClick?: (row: T) => void;
  /** 客户端分页（AutoTest a-table 风格：显示总数 + 页大小切换） */
  pagination?: boolean;
  defaultPageSize?: number;
}

/** Arco 风格数据表格：sticky 表头、行 hover、可选分页（总数+页大小）、加载态、空状态 */
export default function DataTable<T extends { id: string }>({
  columns, rows, loading, emptyText = "暂无数据", emptyHint, rowActions, rowActionsWidth = "w-28", onRowClick,
  pagination = false, defaultPageSize = 10,
}: DataTableProps<T>) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultPageSize);

  useEffect(() => { setPage(1); }, [rows.length]);

  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(
    () => (pagination ? rows.slice((safePage - 1) * pageSize, safePage * pageSize) : rows),
    [rows, pagination, safePage, pageSize]
  );

  const colCount = columns.length + (rowActions ? 1 : 0);
  const alignCls = (a?: string) => a === "center" ? "text-center" : a === "right" ? "text-right" : "text-left";

  return (
    <div className="flex flex-col min-h-0 flex-1">
      <div className="flex-1 min-h-0 overflow-auto rounded-lg border border-border/60 bg-bg-card">
        <table className="w-full text-xs">
          <thead className="sticky top-0 z-10 bg-bg-elevated text-text-secondary backdrop-blur-sm">
            <tr>
              {columns.map((c) => (
                <th key={c.key} style={{ width: c.width }} className={`${alignCls(c.align)} px-3 py-2.5 font-medium border-b border-border/60 whitespace-nowrap`}>{c.title}</th>
              ))}
              {rowActions && <th className={`${rowActionsWidth} px-3 py-2.5 border-b border-border/60 text-center`}>操作</th>}
            </tr>
          </thead>
          <tbody>
            {pagedRows.map((row) => (
              <tr
                key={row.id}
                onClick={() => onRowClick?.(row)}
                className={`border-b border-border/30 last:border-0 transition-colors ${onRowClick ? "cursor-pointer" : ""} hover:bg-bg-elevated/50`}
              >
                {columns.map((c) => (
                  <td key={c.key} className={`${alignCls(c.align)} px-3 py-2.5 text-text-secondary`}>{c.render ? c.render(row) : String((row as any)[c.key] ?? "—")}</td>
                ))}
                {rowActions && (
                  <td className="px-3 py-2 whitespace-nowrap text-center" onClick={(e) => e.stopPropagation()}>
                    <div className="inline-flex items-center gap-0.5">{rowActions(row)}</div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {loading && (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-text-tertiary">
            <Loader2 className="w-4 h-4 animate-spin" /> 加载中…
          </div>
        )}
        {!loading && rows.length === 0 && (
          <div className="py-12 text-center">
            <Inbox className="w-8 h-8 mx-auto text-text-tertiary/50 mb-2" />
            <div className="text-xs text-text-tertiary">{emptyText}</div>
            {emptyHint && <div className="text-[11px] text-text-tertiary/70 mt-1">{emptyHint}</div>}
          </div>
        )}
      </div>
      {pagination && rows.length > 0 && (
        <div className="flex items-center justify-end gap-3 py-2.5 px-1 text-[11px] text-text-tertiary shrink-0">
          <span>共 {rows.length} 条</span>
          <select
            value={pageSize}
            onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}
            className="rounded border border-border/60 bg-bg-elevated px-1.5 py-0.5 text-[11px] text-text-secondary outline-none"
            aria-label="每页条数"
          >
            {[10, 20, 50].map((n) => <option key={n} value={n}>{n} 条/页</option>)}
          </select>
          <span className="flex items-center gap-1">
            <button disabled={safePage <= 1} onClick={() => setPage((p) => p - 1)} className="rounded p-0.5 hover:bg-bg-elevated disabled:opacity-40" aria-label="上一页"><ChevronLeft className="w-3.5 h-3.5" /></button>
            <span>{safePage} / {totalPages}</span>
            <button disabled={safePage >= totalPages} onClick={() => setPage((p) => p + 1)} className="rounded p-0.5 hover:bg-bg-elevated disabled:opacity-40" aria-label="下一页"><ChevronRight className="w-3.5 h-3.5" /></button>
          </span>
        </div>
      )}
    </div>
  );
}

/** 统一操作文字按钮（AutoTest a-button type=text size=mini 风格：图标+文字，hover 变色） */
export function TextAction({ icon, label, onClick, danger, title }: { icon?: ReactNode; label: string; onClick: () => void; danger?: boolean; title?: string }) {
  return (
    <button
      onClick={onClick}
      title={title || label}
      className={`inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] transition-colors ${danger ? "text-text-tertiary hover:text-danger hover:bg-danger/10" : "text-text-tertiary hover:text-accent hover:bg-accent/10"}`}
    >
      {icon}
      {label && <span>{label}</span>}
    </button>
  );
}

/** 统一状态/计数标签（AutoTest a-tag 风格） */
export function Tag({ children, color = "blue" }: { children: ReactNode; color?: "blue" | "green" | "orange" | "gray" | "red" | "cyan" | "pink" }) {
  const cls = {
    blue: "bg-accent/10 text-accent border-accent/20",
    green: "bg-success/10 text-success border-success/20",
    orange: "bg-warning/10 text-warning border-warning/20",
    red: "bg-danger/10 text-danger border-danger/20",
    gray: "bg-bg-elevated text-text-tertiary border-border/60",
    // FIX-STATUS-COLOR：审核状态五态配色（优化待审核=青、不可用=粉），与设计稿对齐
    cyan: "bg-cyan-500/10 text-cyan-600 border-cyan-500/20 dark:text-cyan-400",
    pink: "bg-pink-500/10 text-pink-600 border-pink-500/20 dark:text-pink-400",
  }[color];
  return <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] leading-4 ${cls}`}>{children}</span>;
}
