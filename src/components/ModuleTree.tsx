import { useMemo, useState } from "react";
import { ChevronRight, Folder, FolderOpen, Pencil, Trash2, Search, MoreHorizontal } from "lucide-react";
import type { ModuleNode } from "@/types/autotest";
import { promptAction } from "@/components/PromptDialog";
import { confirmAction } from "@/components/ConfirmDialog";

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

/** 通用 5 级模块树（AutoTest ModulePanel 风格：标题 + 搜索 + 「操作」下拉 + show-line 树） */
export default function ModuleTree({
  nodes, selectedId, onSelect, onCreate, onRename, onDelete, onReorder, title = "模块管理",
}: ModuleTreeProps) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [keyword, setKeyword] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const tree = buildModuleTree(nodes);

  // 搜索过滤（保留含关键词的节点及其祖先链）
  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return tree;
    const filter = (list: ModuleNode[]): ModuleNode[] =>
      list.reduce<ModuleNode[]>((acc, n) => {
        const children = filter(n.children);
        if (n.name.toLowerCase().includes(kw) || children.length) acc.push({ ...n, children });
        return acc;
      }, []);
    return filter(tree);
  }, [tree, keyword]);

  const canCreate = (level: number) => level < MAX_LEVEL;
  const selectedNode = useMemo(() => flattenTree(tree).find((n) => n.id === selectedId) || null, [tree, selectedId]);

  const toggle = (id: string) => setCollapsed((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  // 「操作」下拉动作（AutoTest：添加根模块/添加子模块/编辑模块/删除模块）
  const runAction = async (action: "addRoot" | "addChild" | "edit" | "delete") => {
    if (action === "addRoot") { await onCreate?.("", 1); return; }
    if (!selectedNode) { await confirmAction({ title: "提示", message: "请先选择一个模块", confirmLabel: "知道了" }); return; }
    if (action === "addChild") {
      if (!canCreate(selectedNode.level)) return;
      await onCreate?.(selectedNode.id, selectedNode.level + 1);
      return;
    }
    if (action === "edit") {
      const name = await promptAction({ title: "编辑模块", label: "模块名称", initialValue: selectedNode.name });
      if (name?.trim()) onRename?.(selectedNode.id, name.trim());
      return;
    }
    if (action === "delete") {
      if (selectedNode.children.length > 0) { await confirmAction({ title: "无法删除", message: "该模块下存在子模块，请先删除子模块。", confirmLabel: "知道了" }); return; }
      const ok = await confirmAction({ title: "确认删除", message: `确定要删除模块 "${selectedNode.name}" 吗？`, confirmLabel: "确认" });
      if (ok) onDelete?.(selectedNode.id);
    }
  };

  const renderNode = (node: ModuleNode): React.ReactNode => {
    const expanded = !collapsed.has(node.id);
    const hasChildren = node.children.length > 0;
    return (
      <div key={node.id} className="relative">
        <div className={`group relative flex items-center rounded-md pr-1 transition-colors ${selectedId === node.id ? "bg-accent/10" : "hover:bg-bg-elevated/70"}`}>
          {/* show-line 连接线 */}
          <div className="absolute left-[13px] top-0 h-full w-px bg-border/50" aria-hidden />
          <button type="button" onClick={() => {
            const willExpand = collapsed.has(node.id);
            toggle(node.id);
            // 展开文件夹的同时选中该模块，右侧接口列表随之过滤（否则「展开但列表不过滤」不符合直觉）
            if (willExpand) onSelect?.(node.id);
          }} disabled={!hasChildren}
            className={`relative z-10 flex h-7 w-7 shrink-0 items-center justify-center bg-bg-card text-text-tertiary disabled:opacity-0 ${hasChildren ? "" : "opacity-0"}`}
            aria-label={expanded ? "折叠" : "展开"}>
            <ChevronRight className={`h-3.5 w-3.5 transition-transform ${expanded ? "rotate-90" : ""}`} />
          </button>
          <button type="button" onClick={() => {
            onSelect?.(node.id);
            // 选中模块时自动展开其子节点，方便直接看到下级
            setCollapsed((prev) => { const next = new Set(prev); next.delete(node.id); return next; });
          }}
            className={`relative z-10 flex min-w-0 flex-1 items-center gap-1.5 bg-bg-card py-1.5 text-left text-xs ${selectedId === node.id ? "font-medium text-accent" : "text-text-secondary"}`}>
            {expanded ? <FolderOpen className="h-4 w-4 shrink-0 text-accent" /> : <Folder className="h-4 w-4 shrink-0 text-text-tertiary" />}
            <span className="min-w-0 flex-1 truncate">{node.name}</span>
          </button>
          {onRename && (
            <button type="button" onClick={async () => { const name = await promptAction({ title: "编辑模块", label: "模块名称", initialValue: node.name }); if (name?.trim()) onRename(node.id, name.trim()); }} title="编辑" className="relative z-10 hidden group-hover:flex bg-bg-card p-1 text-text-tertiary hover:text-accent"><Pencil className="h-3 w-3" /></button>
          )}
          {onDelete && (
            // FIX-C15: hover 垃圾桶此前直接触发 onDelete（无确认、失败也无提示）；与「操作」下拉一致先确认再删
            <button type="button" onClick={async () => {
              if (node.children.length > 0) {
                await confirmAction({ title: "无法删除", message: "该模块下存在子模块，请先删除子模块。", confirmLabel: "知道了" });
                return;
              }
              const ok = await confirmAction({ title: "确认删除", message: `确定要删除模块 "${node.name}" 吗？`, confirmLabel: "确认" });
              if (ok) onDelete(node.id);
            }} title="删除" className="relative z-10 hidden group-hover:flex bg-bg-card p-1 text-text-tertiary hover:text-danger"><Trash2 className="h-3 w-3" /></button>
          )}
        </div>
        {expanded && hasChildren && <div className="ml-[13px] border-l border-border/50 pl-0">{node.children.map(renderNode)}</div>}
      </div>
    );
  };

  return (
    <div className="flex h-full flex-col">
      {/* 标题栏（AutoTest 卡片标题风） */}
      <div className="flex items-center justify-between border-b border-border/60 px-4 py-3 shrink-0">
        <span className="text-xs font-semibold text-text">{title}</span>
      </div>
      {/* 搜索 + 操作下拉 */}
      <div className="space-y-2.5 border-b border-border/60 px-4 py-3 shrink-0">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-tertiary" />
          <input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="请输入模块名称"
            className="w-full rounded-md border border-border/60 bg-bg-elevated py-1.5 pl-8 pr-2 text-xs text-text outline-none transition-colors focus:border-accent"
          />
        </div>
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="flex w-20 items-center justify-center gap-1 rounded-md bg-accent px-2 py-1 text-xs font-medium text-white transition-colors hover:bg-accent-hover"
          >
            <MoreHorizontal className="h-3.5 w-3.5" /> 操作
          </button>
          {menuOpen && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setMenuOpen(false)} />
              <div className="absolute left-0 top-full z-30 mt-1 w-32 overflow-hidden rounded-md border border-border bg-bg-card py-1 shadow-lg">
                {([
                  ["addRoot", "添加根模块", true],
                  ["addChild", "添加子模块", !!selectedNode && canCreate(selectedNode.level)],
                  ["edit", "编辑模块", !!selectedNode],
                  ["delete", "删除模块", !!selectedNode],
                ] as const).map(([action, label, enabled]) => (
                  <button
                    key={action}
                    disabled={!enabled}
                    onClick={() => { setMenuOpen(false); void runAction(action); }}
                    className="block w-full px-3 py-1.5 text-center text-xs text-text-secondary transition-colors hover:bg-bg-elevated hover:text-text disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
      {/* 树 */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 py-3">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 text-text-tertiary">
            <Folder className="mb-2 h-8 w-8 opacity-40" />
            <div className="text-xs">{keyword ? "无匹配模块" : "暂无模块数据"}</div>
          </div>
        ) : filtered.map(renderNode)}
      </div>
    </div>
  );
}
