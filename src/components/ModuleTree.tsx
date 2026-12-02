import { useState } from "react";
import { ChevronRight, Folder, FolderOpen, Plus, Pencil, Trash2, GripVertical } from "lucide-react";
import type { ModuleNode } from "@/types/wharttest";
import { promptAction } from "@/components/PromptDialog";

export interface ModuleNodeInput {
  id: string;
  name: string;
  parentId: string;
  level?: number;
  sortOrder?: number;
}

const MAX_LEVEL = 5;

/** 沿 parentId 链计算层级（根为 1，孤儿视为根） */
export function computeLevel(id: string, nodes: ModuleNodeInput[]): number {
  const map = new Map(nodes.map((n) => [n.id, n]));
  let level = 1;
  let current = map.get(id);
  const visited = new Set<string>([id]);
  while (current?.parentId && !visited.has(current.parentId)) {
    const parent = map.get(current.parentId);
    if (!parent) break; // 父节点不存在（孤儿或数据不一致）→ 视为根
    visited.add(current.parentId);
    level += 1;
    current = parent;
  }
  return Math.min(level, MAX_LEVEL);
}

/** 扁平列表 → 树（孤儿节点提升为根），按 sortOrder/name 排序 */
export function buildModuleTree(nodes: ModuleNodeInput[]): ModuleNode[] {
  const map = new Map<string, ModuleNode>();
  for (const n of nodes) {
    map.set(n.id, { id: n.id, name: n.name, parentId: n.parentId, level: computeLevel(n.id, nodes), sortOrder: n.sortOrder ?? 0, children: [] });
  }
  const roots: ModuleNode[] = [];
  for (const n of nodes) {
    const node = map.get(n.id)!;
    const parent = n.parentId ? map.get(n.parentId) : undefined;
    if (parent && parent.id !== node.id && !isDescendant(parent, node.id, map)) parent.children.push(node);
    else roots.push(node);
  }
  const sort = (list: ModuleNode[]) => {
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "zh-CN"));
    list.forEach((n) => sort(n.children));
  };
  sort(roots);
  return roots;
}

function isDescendant(node: ModuleNode, targetId: string, map: Map<string, ModuleNode>): boolean {
  let current: ModuleNode | undefined = node;
  const seen = new Set<string>();
  while (current?.parentId && !seen.has(current.parentId)) {
    seen.add(current.parentId);
    if (current.parentId === targetId) return true;
    current = map.get(current.parentId);
  }
  return false;
}

export function countDescendants(node: ModuleNode): number {
  return node.children.reduce((sum, child) => sum + 1 + countDescendants(child), 0);
}

export function flattenTree(nodes: ModuleNode[]): ModuleNode[] {
  return nodes.flatMap((n) => [n, ...flattenTree(n.children)]);
}

interface ModuleTreeProps {
  nodes: ModuleNodeInput[];
  selectedId?: string;
  onSelect?: (id: string) => void;
  onCreate?: (parentId: string, level: number) => void;
  onRename?: (id: string, name: string) => void;
  onDelete?: (id: string) => void;
  onReorder?: (id: string, direction: "up" | "down") => void;
  title?: string;
}

/** 通用 5 级模块树：支持展开/选择/新建/重命名/删除/排序 */
export default function ModuleTree({
  nodes, selectedId, onSelect, onCreate, onRename, onDelete, onReorder, title,
}: ModuleTreeProps) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const tree = buildModuleTree(nodes);
  const canCreate = (level: number) => level < MAX_LEVEL;

  const toggle = (id: string) => setCollapsed((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const renderNode = (node: ModuleNode): React.ReactNode => {
    const expanded = !collapsed.has(node.id);
    const hasChildren = node.children.length > 0;
    return (
      <div key={node.id} className="mb-0.5">
        <div
          className={`group flex items-center rounded hover:bg-bg-elevated/70 ${selectedId === node.id ? "bg-accent/10" : ""}`}
        >
          <button type="button" onClick={() => toggle(node.id)} disabled={!hasChildren}
            className="flex h-7 w-6 shrink-0 items-center justify-center text-text-tertiary disabled:opacity-30"
            aria-label={expanded ? "折叠" : "展开"}>
            <ChevronRight className={`h-3.5 w-3.5 transition-transform ${expanded ? "rotate-90" : ""}`} />
          </button>
          <button type="button" onClick={() => onSelect?.(node.id)}
            className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 text-left text-xs">
            {expanded ? <FolderOpen className="h-4 w-4 shrink-0 text-accent" /> : <Folder className="h-4 w-4 shrink-0 text-text-secondary" />}
            <span className="min-w-0 flex-1 truncate">{node.name}</span>
            <span className="text-[10px] text-text-tertiary">L{node.level}</span>
          </button>
          {onReorder && (
            <span className="hidden group-hover:flex items-center">
              <button type="button" onClick={() => onReorder(node.id, "up")} title="上移" className="px-1 text-text-tertiary hover:text-accent">↑</button>
              <button type="button" onClick={() => onReorder(node.id, "down")} title="下移" className="px-1 text-text-tertiary hover:text-accent">↓</button>
            </span>
          )}
          {onCreate && canCreate(node.level) && (
            <button type="button" onClick={() => onCreate(node.id, node.level + 1)} title="新建子模块" className="hidden group-hover:flex p-1 text-text-tertiary hover:text-accent"><Plus className="h-3.5 w-3.5" /></button>
          )}
          {onRename && (
            <button type="button" onClick={async () => { const name = await promptAction({ title: "重命名模块", label: "模块名称", initialValue: node.name }); if (name?.trim()) onRename(node.id, name.trim()); }} title="重命名" className="hidden group-hover:flex p-1 text-text-tertiary hover:text-accent"><Pencil className="h-3.5 w-3.5" /></button>
          )}
          {onDelete && (
            <button type="button" onClick={() => onDelete(node.id)} title="删除" className="hidden group-hover:flex p-1 text-text-tertiary hover:text-danger"><Trash2 className="h-3.5 w-3.5" /></button>
          )}
          <GripVertical className="h-3.5 w-3.5 text-text-tertiary opacity-40" />
        </div>
        {expanded && hasChildren && <div className="ml-4 border-l border-border/50 pl-1">{node.children.map(renderNode)}</div>}
      </div>
    );
  };

  return (
    <div className="h-full overflow-auto">
      {title && <div className="mb-2 flex items-center justify-between px-1">
        <span className="text-xs font-semibold text-text-secondary">{title}</span>
        {onCreate && <button type="button" onClick={() => onCreate("", 1)} className="flex items-center gap-1 text-xs text-text-tertiary hover:text-accent"><Plus className="h-3.5 w-3.5" /> 新建</button>}
      </div>}
      {tree.length === 0 && <div className="py-8 text-center text-xs text-text-tertiary">暂无模块</div>}
      {tree.map(renderNode)}
    </div>
  );
}
