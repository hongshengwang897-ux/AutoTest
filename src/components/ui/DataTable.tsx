import type { ReactNode } from "react";
import { Loader2, Inbox } from "lucide-react";

export interface Column<T> {
  key: string;
  title: string;
  width?: string;
  render?: (row: T) => ReactNode;
}

interface DataTableProps<T extends { id: string }> {
  columns: Column<T>[];
  rows: T[];
  loading?: boolean;
  emptyText?: string;
  emptyHint?: string;
  rowActions?: (row: T) => ReactNode;
  onRowClick?: (row: T) => void;
}

/** 统一数据表格：sticky 表头、行 hover、加载态、空状态（含提示） */
export default function DataTable<T extends { id: string }>({
  columns, rows, loading, emptyText = "暂无数据", emptyHint, rowActions, onRowClick,
}: DataTableProps<T>) {
  const colCount = columns.length + (rowActions ? 1 : 0);
  return (
    <div className="flex-1 min-h-0 overflow-auto rounded-lg border border-border/60 bg-bg-card">
      <table className="w-full text-xs">
        <thead className="sticky top-0 z-10 bg-bg-elevated text-text-tertiary backdrop-blur-sm">
          <tr>
            {columns.map((c) => (
              <th key={c.key} style={{ width: c.width }} className="text-left px-3 py-2.5 font-medium border-b border-border/60 whitespace-nowrap">{c.title}</th>
            ))}
            {rowActions && <th className="w-20 px-3 py-2.5 border-b border-border/60">操作</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.id}
              onClick={() => onRowClick?.(row)}
              className={`border-b border-border/30 last:border-0 transition-colors ${onRowClick ? "cursor-pointer" : ""} hover:bg-bg-elevated/50`}
            >
              {columns.map((c) => (
                <td key={c.key} className="px-3 py-2.5 text-text-secondary">{c.render ? c.render(row) : String((row as any)[c.key] ?? "—")}</td>
              ))}
              {rowActions && <td className="px-3 py-2 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>{rowActions(row)}</td>}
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
  );
}
