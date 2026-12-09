import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  Search,
  Plus,
  Copy,
  Tag,
  Filter,
  Grid3X3,
  List,
  Star,
  Edit,
  Trash2,
  ChevronDown,
  Eye,
  Hash,
  MousePointerClick,
  Type,
  Link2,
  Image as ImageIcon,
  Sparkles,
  CheckCircle,
  X,
  Zap,
  Globe,
  Download,
  Play,
  Square,
  CheckSquare,
  Folder,
  FolderDot,
  FolderOpen,
  Loader2,
  Monitor,
} from "lucide-react";
import {
  elementTypeLabels,
  elementSourceLabels,
} from "@/data/elements";
import { useElementStore } from "@/store/elementStore";
import type { ElementItem, ElementType, ElementSource, DetectedElement } from "@/types";
import { confirmAction } from "@/components/ConfirmDialog";
import { writeClipboard } from "@/lib/clipboard";
import { get, post } from "@/api/client";

const typeIcons: Record<ElementType, typeof Type> = {
  button: MousePointerClick,
  input: Type,
  text: Type,
  link: Link2,
  image: ImageIcon,
  select: ChevronDown,
  checkbox: CheckCircle,
  radio: CheckCircle,
  container: Grid3X3,
};

/** FIX-P1-TYPE：脏类型兜底——typeIcons[非法type] 为 undefined 时直接渲染会抛
 *  "Element type is invalid" 并整页崩溃；统一经此取值，未知类型回退通用图标。 */
const iconFor = (type: string): typeof Type => typeIcons[type as ElementType] ?? Type;
/** 同上的文案兜底 */
const labelFor = (type: string): string => elementTypeLabels[type as ElementType] ?? "其他";

type DialogMode = "none" | "manual" | "auto-import" | "page-import";

/* ---------- 组件外纯函数（不依赖组件 state，独立可测） ---------- */

/** 按来源取展示配置：列表卡片/表格行内联三元逻辑统一收口；来源未知时回退默认样式 */
function getPageSourceConfig(el: ElementItem) {
  return elementSourceLabels[el.source] || {
    label: el.source || "未知",
    color: "bg-bg-elevated text-text-tertiary border-border",
    icon: "📌",
  };
}

/** 详情抽屉来源徽标展示配置（保持原内联三元的渲染结果逐字不变） */
function getSourceBadgeConfig(el: ElementItem) {
  const cfg = elementSourceLabels[el.source];
  const color = (cfg || { color: "bg-bg-elevated text-text-tertiary border-border" }).color;
  const icon = (cfg || { icon: "📌" }).icon;
  const label = (cfg || { label: el.source || "未知" }).label;
  return { color, icon, label };
}

/** 手动新增/编辑表单校验：名称与选择器必填 */
function isManualElementValid(name: string, selector: string): boolean {
  return Boolean(name.trim() && selector.trim());
}

/** 由表单字段构造 ElementItem（编辑时沿用 initial 的 id/createdAt/usageCount/source） */
function buildManualElement(
  initial: ElementItem | null,
  fields: {
    name: string;
    type: ElementType;
    selector: string;
    selectorType: "css" | "xpath" | "text" | "role";
    page: string;
    description: string;
    tags: string;
  }
): ElementItem {
  return {
    id: initial?.id || `el-new-${Date.now()}`,
    name: fields.name.trim(),
    type: fields.type,
    selector: fields.selector.trim(),
    selectorType: fields.selectorType,
    page: fields.page.trim() || "未分类",
    description: fields.description.trim(),
    tags: fields.tags.split(",").map((t) => t.trim()).filter(Boolean),
    createdAt: initial?.createdAt || new Date().toISOString(),
    usageCount: initial?.usageCount || 0,
    source: initial?.source || "manual",
  };
}

/** 自动识别结果是否无待导入项（无勾选条目即视为空） */
function isAutoDetectedEmpty(detected: DetectedElement[]): boolean {
  return detected.filter((d) => d.checked).length === 0;
}

/** 由识别结果条目构造待导入的 ElementItem */
function buildImportElement(
  d: DetectedElement,
  imported: Record<string, string>,
  pageName: string,
  sourceUrl: string
): ElementItem {
  return {
    id: `el-auto-${Date.now()}-${d.id}`,
    name: imported[d.id] || d.suggestedName,
    type: d.type,
    selector: d.selector,
    selectorType: d.selectorType,
    page: pageName,
    description: d.description || `自动识别于 ${sourceUrl}`,
    tags: d.tag ? [d.tag] : [],
    createdAt: new Date().toISOString(),
    usageCount: 0,
    source: "auto-import" as ElementSource,
  };
}

/** 批量选择集合：从 Set 中移除指定 id（返回新集合） */
function removeIdFromSet(prev: Set<string>, id: string): Set<string> {
  const next = new Set(prev);
  next.delete(id);
  return next;
}
/** 批量选择集合：翻转指定 id 的选中态（返回新集合） */
function toggleIdInSet(prev: Set<string>, id: string): Set<string> {
  const next = new Set(prev);
  if (next.has(id)) next.delete(id); else next.add(id);
  return next;
}
/** 按搜索词与类型/来源/页面筛选条件过滤元素列表 */
function filterElements(
  elements: ElementItem[],
  search: string,
  typeFilter: ElementType | "all",
  sourceFilter: ElementSource | "all",
  pageFilter: string
): ElementItem[] {
  return elements.filter((el) => {
    const matchSearch =
      el.name.toLowerCase().includes(search.toLowerCase()) ||
      el.selector.toLowerCase().includes(search.toLowerCase()) ||
      (el.description || "").toLowerCase().includes(search.toLowerCase());
    const matchType = typeFilter === "all" || el.type === typeFilter;
    const matchSource = sourceFilter === "all" || el.source === sourceFilter;
    const matchPage = pageFilter === "all" || el.page === pageFilter;
    return matchSearch && matchType && matchSource && matchPage;
  });
}

/** 筛选与派生数据 hook：搜索词/类型/来源/页面筛选状态 + 过滤结果与聚合列表 */
function useElementFilters(elements: ElementItem[]) {
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<ElementType | "all">("all");
  const [sourceFilter, setSourceFilter] = useState<ElementSource | "all">("all");
  const [pageFilter, setPageFilter] = useState<string>("all");
  const allPages = useMemo(
    () => Array.from(new Set(elements.map((e) => e.page).filter(Boolean))).sort(),
    [elements]
  );
  const allTypes = Array.from(new Set(elements.map((e) => e.type))) as ElementType[];
  const filtered = useMemo(
    () => filterElements(elements, search, typeFilter, sourceFilter, pageFilter),
    [elements, search, typeFilter, sourceFilter, pageFilter]
  );
  return { search, setSearch, typeFilter, setTypeFilter, sourceFilter, setSourceFilter, pageFilter, setPageFilter, allPages, allTypes, filtered };
}

/** 元素 store 动作集合：挂载时加载列表，返回列表数据与增删改动作 */
function useElementStoreActions() {
  const elements = useElementStore((s) => s.elements);
  const addElements = useElementStore((s) => s.addElements);
  const removeElement = useElementStore((s) => s.removeElement);
  const updateElement = useElementStore((s) => s.updateElement);
  const loadElements = useElementStore((s) => s.loadElements);
  useEffect(() => { loadElements(); }, []);
  return { elements, addElements, removeElement, updateElement };
}

/** toast 轻提示 hook：展示消息并在 2.5s 后自动消失 */
function useElementToast() {
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | undefined>(undefined);
  const flashToast = useCallback((msg: string) => {
    setToast(msg);
    // 新消息先清掉旧定时器，避免互相覆盖提前消失
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2500);
  }, []);
  // 卸载时清理 toast 定时器
  useEffect(() => () => window.clearTimeout(toastTimerRef.current), []);
  return { toast, flashToast };
}
/** 批量选择 hook：全选/单选/批量删除（依赖与回调经参数注入，hooks 仍在顶层） */
function useElementSelection({ filtered, selected, clearSelected, removeElement, flashToast }: {
  filtered: ElementItem[];
  selected: ElementItem | null;
  clearSelected: () => void;
  removeElement: (id: string) => Promise<{ ok: boolean; error?: string }>;
  flashToast: (msg: string) => void;
}) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchDeleting, setBatchDeleting] = useState(false);
  const allFilteredSelected = filtered.length > 0 && filtered.every((el) => selectedIds.has(el.id));
  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((el) => el.id)));
    }
  };
  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => toggleIdInSet(prev, id));
  };
  const removeFromSelection = (id: string) => {
    setSelectedIds((prev) => removeIdFromSet(prev, id));
  };
  const handleBatchDelete = async () => {
    if (selectedIds.size === 0) return;
    if (!await confirmAction({ title: "批量删除元素？", message: `将删除选中的 ${selectedIds.size} 个元素。`, detail: "此操作无法恢复。", confirmLabel: "确认删除" })) return;
    setBatchDeleting(true);
    let done = 0;
    for (const id of selectedIds) {
      await removeElement(id);
      done++;
    }
    flashToast(`已删除 ${done} 个元素`);
    setBatchDeleting(false);
    setSelectedIds(new Set());
    if (selected && selectedIds.has(selected.id)) clearSelected();
  };
  return { selectedIds, batchDeleting, allFilteredSelected, toggleSelectAll, toggleSelectOne, removeFromSelection, handleBatchDelete };
}
/** 单条元素删除：失败提示 toast，成功后联动清理详情选中与批量勾选 */
async function removeSingleElement(
  removeElement: (id: string) => Promise<{ ok: boolean; error?: string }>,
  flashToast: (msg: string) => void,
  id: string,
  selected: ElementItem | null,
  clearSelected: () => void,
  removeFromSelection: (id: string) => void
) {
  const result = await removeElement(id);
  if (!result.ok) {
    flashToast(result.error || "删除元素失败");
    return;
  }
  if (selected?.id === id) clearSelected();
  removeFromSelection(id);
}

/** 手动新增/编辑保存：编辑走更新、新建走批量新增（含成功 toast 与关窗） */
async function upsertManualElement(
  updateElement: (id: string, updates: Partial<ElementItem>) => Promise<{ ok: boolean; error?: string }>,
  addElements: (items: Partial<ElementItem>[]) => Promise<{ ok: boolean; error?: string }>,
  flashToast: (msg: string) => void,
  closeDialog: () => void,
  editingElement: ElementItem | null,
  el: ElementItem
): Promise<boolean> {
  if (editingElement) {
    const result = await updateElement(editingElement.id, el);
    if (result.ok) {
      flashToast("元素已更新");
      closeDialog();
    }
    return result.ok;
  }
  const result = await addElements([el]);
  if (result.ok) flashToast("元素已保存");
  else flashToast(result.error || "保存元素失败");
  if (result.ok) closeDialog();
  return result.ok;
}

/** 自动识别结果批量导入：成功后 toast 并关窗 */
async function importAutoElements(
  addElements: (items: Partial<ElementItem>[]) => Promise<{ ok: boolean; error?: string }>,
  flashToast: (msg: string) => void,
  closeDialog: () => void,
  elements: ElementItem[]
) {
  const result = await addElements(elements);
  if (result.ok) {
    flashToast(`已保存 ${elements.length} 个元素`);
    closeDialog();
  }
  return result;
}

/** 元素复制/删除/手动保存/自动导入 hook（依赖 store 动作与回调，经参数注入） */
function useElementCrud({ flashToast, addElements, removeElement, updateElement, editingElement, selected, closeDialog, clearSelected, removeFromSelection }: {
  flashToast: (msg: string) => void;
  addElements: (items: Partial<ElementItem>[]) => Promise<{ ok: boolean; error?: string }>;
  removeElement: (id: string) => Promise<{ ok: boolean; error?: string }>;
  updateElement: (id: string, updates: Partial<ElementItem>) => Promise<{ ok: boolean; error?: string }>;
  editingElement: ElementItem | null;
  selected: ElementItem | null;
  closeDialog: () => void;
  clearSelected: () => void;
  removeFromSelection: (id: string) => void;
}) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copySelector = async (el: ElementItem) => {
    if (await writeClipboard(el.selector)) {
      setCopiedId(el.id);
      setTimeout(() => setCopiedId(null), 1500);
    } else {
      flashToast("复制失败，请手动选择选择器");
    }
  };
  const deleteElement = (id: string) =>
    removeSingleElement(removeElement, flashToast, id, selected, clearSelected, removeFromSelection);
  const handleManualAdd = (el: ElementItem) =>
    upsertManualElement(updateElement, addElements, flashToast, closeDialog, editingElement, el);
  const handleAutoImport = (elements: ElementItem[]) =>
    importAutoElements(addElements, flashToast, closeDialog, elements);
  return { copiedId, copySelector, deleteElement, handleManualAdd, handleAutoImport };
}

/** 网格/表格视图共享的 props 形状 */
type ElementListProps = {
  filtered: ElementItem[];
  selectedIds: Set<string>;
  copiedId: string | null;
  onToggleSelectOne: (id: string) => void;
  onSelect: (el: ElementItem) => void;
  onCopy: (el: ElementItem) => void;
};

/** 各区块聚合层共用的 hook 返回值形状（避免长 prop 清单） */
type FiltersBundle = ReturnType<typeof useElementFilters>;
type SelectionBundle = ReturnType<typeof useElementSelection>;
type CrudBundle = ReturnType<typeof useElementCrud>;

export default function ElementLibrary() {
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [selected, setSelected] = useState<ElementItem | null>(null);
  const [dialogMode, setDialogMode] = useState<DialogMode>("none");
  const [editingElement, setEditingElement] = useState<ElementItem | null>(null);

  const { elements, addElements, removeElement, updateElement } = useElementStoreActions();
  const filters = useElementFilters(elements);
  const { toast, flashToast } = useElementToast();
  const selection = useElementSelection({ filtered: filters.filtered, selected, clearSelected: () => setSelected(null), removeElement, flashToast });
  const crud = useElementCrud({
    flashToast, addElements, removeElement, updateElement,
    editingElement, selected,
    closeDialog: () => setDialogMode("none"),
    clearSelected: () => setSelected(null),
    removeFromSelection: selection.removeFromSelection,
  });

  return (
    <div className="h-screen flex flex-col animate-fade-in">
      <LibraryHeader
        total={elements.length}
        onOpenPageImport={() => setDialogMode("page-import")}
        onOpenAutoImport={() => setDialogMode("auto-import")}
        onNewElement={() => { setEditingElement(null); setDialogMode("manual"); }}
      />
      <ElementContentArea
        elements={elements}
        filters={filters}
        selection={selection}
        crud={crud}
        viewMode={viewMode}
        setViewMode={setViewMode}
        setSelected={setSelected}
      />
      <ElementDialogLayer
        dialogMode={dialogMode}
        selected={selected}
        editingElement={editingElement}
        toast={toast}
        filters={filters}
        crud={crud}
        setSelected={setSelected}
        setEditingElement={setEditingElement}
        setDialogMode={setDialogMode}
      />
    </div>
  );
}

/** 主区聚合层：侧边栏 + 工具栏 + 网格/表格视图 + 底部统计 */
function ElementContentArea({ elements, filters, selection, crud, viewMode, setViewMode, setSelected }: {
  elements: ElementItem[];
  filters: FiltersBundle;
  selection: SelectionBundle;
  crud: CrudBundle;
  viewMode: "grid" | "list";
  setViewMode: (v: "grid" | "list") => void;
  setSelected: (el: ElementItem | null) => void;
}) {
  return (
    <div className="flex-1 flex overflow-hidden">
      <LibrarySidebar
        elements={elements}
        allPages={filters.allPages}
        allTypes={filters.allTypes}
        pageFilter={filters.pageFilter}
        setPageFilter={filters.setPageFilter}
        typeFilter={filters.typeFilter}
        setTypeFilter={filters.setTypeFilter}
        sourceFilter={filters.sourceFilter}
        setSourceFilter={filters.setSourceFilter}
      />
      <div className="flex-1 flex flex-col overflow-hidden">
        <LibraryToolbar
          allFilteredSelected={selection.allFilteredSelected}
          onToggleSelectAll={selection.toggleSelectAll}
          search={filters.search}
          onSearchChange={filters.setSearch}
          selectedCount={selection.selectedIds.size}
          batchDeleting={selection.batchDeleting}
          onBatchDelete={selection.handleBatchDelete}
          filteredCount={filters.filtered.length}
          totalCount={elements.length}
          viewMode={viewMode}
          setViewMode={setViewMode}
        />
        <ElementViewSwitch
          filters={filters}
          selection={selection}
          crud={crud}
          viewMode={viewMode}
          setViewMode={setViewMode}
          setSelected={setSelected}
        />
        <ElementListFooter count={filters.filtered.length} />
      </div>
    </div>
  );
}

/** 视图切换层：按 viewMode 渲染网格/表格视图（props 直通子视图） */
function ElementViewSwitch({ filters, selection, crud, viewMode, setViewMode, setSelected }: {
  filters: FiltersBundle;
  selection: SelectionBundle;
  crud: CrudBundle;
  viewMode: "grid" | "list";
  setViewMode: (v: "grid" | "list") => void;
  setSelected: (el: ElementItem | null) => void;
}) {
  return viewMode === "grid" ? (
    <ElementGridView
      filtered={filters.filtered}
      selectedIds={selection.selectedIds}
      copiedId={crud.copiedId}
      onToggleSelectOne={selection.toggleSelectOne}
      onSelect={setSelected}
      onCopy={crud.copySelector}
    />
  ) : (
    <ElementTableView
      filtered={filters.filtered}
      selectedIds={selection.selectedIds}
      copiedId={crud.copiedId}
      onToggleSelectOne={selection.toggleSelectOne}
      onSelect={setSelected}
      onCopy={crud.copySelector}
      onDelete={crud.deleteElement}
    />
  );
}

/** 弹窗/抽屉/Toast 聚合层：按 dialogMode 渲染对应弹窗 */
function ElementDialogLayer({ dialogMode, selected, editingElement, toast, filters, crud, setSelected, setEditingElement, setDialogMode }: {
  dialogMode: DialogMode;
  selected: ElementItem | null;
  editingElement: ElementItem | null;
  toast: string | null;
  filters: FiltersBundle;
  crud: CrudBundle;
  setSelected: (el: ElementItem | null) => void;
  setEditingElement: (el: ElementItem | null) => void;
  setDialogMode: (v: DialogMode) => void;
}) {
  return (
    <>
      {dialogMode === "manual" && (
        <ManualAddDialog initial={editingElement} onClose={() => setDialogMode("none")} onAdd={crud.handleManualAdd} />
      )}
      {dialogMode === "auto-import" && (
        <AutoImportDialog onClose={() => setDialogMode("none")} onImport={crud.handleAutoImport} />
      )}
      {dialogMode === "page-import" && (
        <PageImportDialog onClose={() => setDialogMode("none")} onStartAutoImport={() => setDialogMode("auto-import")} />
      )}
      {selected && (
        <ElementDetailDrawer
          selected={selected}
          copied={crud.copiedId === selected.id}
          onCopy={crud.copySelector}
          onClose={() => setSelected(null)}
          onEdit={() => { setEditingElement(selected); setSelected(null); setDialogMode("manual"); }}
          onDelete={() => crud.deleteElement(selected.id)}
        />
      )}
      {toast && <ToastBanner message={toast} />}
    </>
  );
}

/** 卡片网格视图：空态提示 + 元素卡片（复选/复制交互经回调上抛） */
function ElementGridView({
  filtered, selectedIds, copiedId,
  onToggleSelectOne, onSelect, onCopy,
}: ElementListProps) {
  return (
    <div className="flex-1 overflow-y-auto p-6">
      {filtered.length === 0 ? (
        <div className="text-center py-12 text-text-tertiary">没有找到匹配的元素</div>
      ) : (
        <div className="grid grid-cols-3 gap-4">
          {filtered.map((el) => (
            <ElementGridCard
              key={el.id}
              el={el}
              copied={copiedId === el.id}
              selected={selectedIds.has(el.id)}
              onToggleSelectOne={onToggleSelectOne}
              onSelect={onSelect}
              onCopy={onCopy}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** 表格列表视图：元素行（复选/复制/删除交互经回调上抛） */
function ElementTableView({
  filtered, selectedIds, copiedId,
  onToggleSelectOne, onSelect, onCopy, onDelete,
}: ElementListProps & { onDelete: (id: string) => void }) {
  return (
    <div className="flex-1 overflow-y-auto">
      <table className="w-full">
        <thead>
          <tr className="bg-bg-elevated/50 border-b border-border/60">
            <th className="w-10"></th>
            <th className="text-left text-xs font-medium text-text-tertiary uppercase px-4 py-3">元素名称</th>
            <th className="text-left text-xs font-medium text-text-tertiary uppercase px-4 py-3">类型</th>
            <th className="text-left text-xs font-medium text-text-tertiary uppercase px-4 py-3">来源</th>
            <th className="text-left text-xs font-medium text-text-tertiary uppercase px-4 py-3">选择器</th>
            <th className="text-left text-xs font-medium text-text-tertiary uppercase px-4 py-3">页面</th>
            <th className="text-right text-xs font-medium text-text-tertiary uppercase px-4 py-3">操作</th>
          </tr>
        </thead>
        <tbody>
          {filtered.map((el) => (
            <ElementTableRow
              key={el.id}
              el={el}
              copied={copiedId === el.id}
              selected={selectedIds.has(el.id)}
              onToggleSelectOne={onToggleSelectOne}
              onSelect={onSelect}
              onCopy={onCopy}
              onDelete={onDelete}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 网格卡片主体：复选框 + 点击选中 + 信息/头部/底部三段 */
function ElementGridCard({ el, copied, selected, onToggleSelectOne, onSelect, onCopy }: {
  el: ElementItem;
  copied: boolean;
  selected: boolean;
  onToggleSelectOne: (id: string) => void;
  onSelect: (el: ElementItem) => void;
  onCopy: (el: ElementItem) => void;
}) {
  const srcCfg = getPageSourceConfig(el);
  return (
    <div
      className={`card p-4 hover:border-accent/40 hover:shadow-lg hover:shadow-accent/5 transition-all cursor-pointer group relative ${
        selected ? "border-accent/50 bg-accent/5 ring-1 ring-accent/20" : ""
      }`}
    >
      {/* 复选框 - 左上角 */}
      <button
        onClick={(e) => {
          e.stopPropagation();
          onToggleSelectOne(el.id);
        }}
        className={`absolute top-3 left-3 p-0.5 rounded transition-opacity ${
          selected ? "opacity-100" : "opacity-0 group-hover:opacity-100"
        }`}
      >
        {selected ? (
          <CheckSquare className="w-4 h-4 text-accent" />
        ) : (
          <Square className="w-4 h-4 text-text-tertiary" />
        )}
      </button>
      <div onClick={() => onSelect(el)}>
        <ElementCardInfo el={el} srcCfg={srcCfg} copied={copied} onCopy={onCopy} />
        <ElementCardFooter el={el} />
      </div>
    </div>
  );
}

/** 网格卡片信息段：图标/名称/来源徽标/复制 + 选择器条 + 描述 */
function ElementCardInfo({ el, srcCfg, copied, onCopy }: {
  el: ElementItem;
  srcCfg: { label: string; color: string; icon: string };
  copied: boolean;
  onCopy: (el: ElementItem) => void;
}) {
  const Icon = iconFor(el.type);
  return (
    <>
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-center gap-2 ml-6">
          <div className="w-8 h-8 rounded-lg bg-accent/15 flex items-center justify-center">
            <Icon className="w-4 h-4 text-accent" />
          </div>
          <div>
            <div className="font-medium text-sm group-hover:text-accent transition-colors">
              {el.name}
            </div>
            <div className="text-xs text-text-tertiary">
              {labelFor(el.type)} · {el.page}
            </div>
          </div>
        </div>
        <ElementCardHeader srcCfg={srcCfg} copied={copied} onCopy={onCopy} el={el} />
      </div>
      <div className="bg-bg-elevated/50 rounded-md px-2.5 py-2 mb-3 border border-border/30">
        <div className="flex items-center gap-1.5 text-xs">
          <span className="text-text-tertiary">{el.selectorType}</span>
          <span className="text-text-tertiary">·</span>
          <code className="text-accent font-mono truncate flex-1">{el.selector}</code>
        </div>
      </div>
      <p className="text-xs text-text-secondary line-clamp-2 mb-3">{el.description}</p>
    </>
  );
}

/** 网格卡片头部右侧：来源徽标 + 复制按钮 */
function ElementCardHeader({ srcCfg, copied, onCopy, el }: {
  srcCfg: { label: string; color: string; icon: string };
  copied: boolean;
  onCopy: (el: ElementItem) => void;
  el: ElementItem;
}) {
  return (
    <div className="flex items-center gap-1">
      <span className={`text-[10px] px-1.5 py-0.5 rounded border ${srcCfg.color}`}>
        {srcCfg.icon} {srcCfg.label}
      </span>
      <button
        onClick={(e) => {
          e.stopPropagation();
          onCopy(el);
        }}
        className="p-1 rounded hover:bg-bg-elevated text-text-tertiary hover:text-accent transition-colors"
        title="复制选择器"
      >
        {copied ? (
          <span className="text-xs text-success">✓</span>
        ) : (
          <Copy className="w-3.5 h-3.5" />
        )}
      </button>
    </div>
  );
}

/** 网格卡片底部：标签（前 2 个） + 使用次数 */
function ElementCardFooter({ el }: { el: ElementItem }) {
  return (
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-1 flex-wrap">
        {(el.tags || []).slice(0, 2).map((tag) => (
          <span key={tag} className="tag bg-accent/10 text-accent">
            <Tag className="w-2.5 h-2.5 mr-0.5" />
            {tag}
          </span>
        ))}
      </div>
      <div className="flex items-center gap-2 text-xs text-text-tertiary">
        <Star className="w-3 h-3" />
        {el.usageCount}
      </div>
    </div>
  );
}

/** 表格单行：复选/名称/类型/来源/选择器/页面/操作单元格 */
function ElementTableRow({ el, copied, selected, onToggleSelectOne, onSelect, onCopy, onDelete }: {
  el: ElementItem;
  copied: boolean;
  selected: boolean;
  onToggleSelectOne: (id: string) => void;
  onSelect: (el: ElementItem) => void;
  onCopy: (el: ElementItem) => void;
  onDelete: (id: string) => void;
}) {
  const Icon = iconFor(el.type);
  const srcCfg = getPageSourceConfig(el);
  return (
    <tr
      className={`border-b border-border/30 hover:bg-bg-elevated/30 transition-colors cursor-pointer ${
        selected ? "bg-accent/5" : ""
      }`}
    >
      <td className="px-3 py-3">
        <button
          onClick={(e) => {
            e.stopPropagation();
            onToggleSelectOne(el.id);
          }}
          className="p-0.5"
        >
          {selected ? (
            <CheckSquare className="w-4 h-4 text-accent" />
          ) : (
            <Square className="w-4 h-4 text-text-tertiary" />
          )}
        </button>
      </td>
      <ElementRowCells el={el} Icon={Icon} srcCfg={srcCfg} onSelect={onSelect} />
      <td className="px-4 py-3">
        <ElementRowActions el={el} copied={copied} onCopy={onCopy} onDelete={onDelete} />
      </td>
    </tr>
  );
}

/** 表格行数据单元格：名称/类型/来源徽标/选择器/页面 */
function ElementRowCells({ el, Icon, srcCfg, onSelect }: {
  el: ElementItem;
  Icon: typeof Type;
  srcCfg: { label: string; color: string; icon: string };
  onSelect: (el: ElementItem) => void;
}) {
  return (
    <>
      <td className="px-4 py-3" onClick={() => onSelect(el)}>
        <div className="flex items-center gap-2">
          <Icon className="w-4 h-4 text-accent" />
          <span className="text-sm font-medium">{el.name}</span>
        </div>
      </td>
      <td className="px-4 py-3 text-sm text-text-secondary" onClick={() => onSelect(el)}>
        {labelFor(el.type)}
      </td>
      <td className="px-4 py-3" onClick={() => onSelect(el)}>
        <span className={`text-[10px] px-1.5 py-0.5 rounded border ${srcCfg.color}`}>
          {srcCfg.icon} {srcCfg.label}
        </span>
      </td>
      <td className="px-4 py-3" onClick={() => onSelect(el)}>
        <code className="text-xs text-accent font-mono bg-bg-elevated/50 px-2 py-1 rounded">
          {el.selector}
        </code>
      </td>
      <td className="px-4 py-3 text-sm text-text-secondary" onClick={() => onSelect(el)}>{el.page}</td>
    </>
  );
}

/** 表格行操作区：复制 + 删除按钮 */
function ElementRowActions({ el, copied, onCopy, onDelete }: {
  el: ElementItem;
  copied: boolean;
  onCopy: (el: ElementItem) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <div className="flex items-center justify-end gap-1">
      <button
        onClick={(e) => {
          e.stopPropagation();
          onCopy(el);
        }}
        className="p-1.5 rounded hover:bg-accent/15 text-text-secondary hover:text-accent transition-colors"
        title="复制"
      >
        {copied ? (
          <span className="text-xs text-success">✓</span>
        ) : (
          <Copy className="w-4 h-4" />
        )}
      </button>
      <button
        onClick={(e) => {
          e.stopPropagation();
          onDelete(el.id);
        }}
        className="p-1.5 rounded hover:bg-bg-elevated text-text-secondary hover:text-danger transition-colors"
        title="删除"
      >
        <Trash2 className="w-4 h-4" />
      </button>
    </div>
  );
}

/* ---------- 页面子渲染组件（同文件，state 与回调通过 props 显式传递） ---------- */

/** 详情抽屉头部条：标题 + 关闭按钮（吸顶） */
function ElementDrawerHeader({ onClose }: { onClose: () => void }) {
  return (
    <div className="sticky top-0 bg-bg-card border-b border-border/60 px-6 py-4 flex items-center justify-between z-10">
      <h2 className="text-lg font-semibold">元素详情</h2>
      <button onClick={onClose} className="p-1 rounded hover:bg-bg-elevated">
        <X className="w-5 h-5" />
      </button>
    </div>
  );
}

/** 详情抽屉身份区：类型图标 + 名称/类型/页面 + 来源徽标 */
function ElementDetailIdentity({ selected }: { selected: ElementItem }) {
  return (
    <div className="flex items-center gap-3">
      <div className="w-12 h-12 rounded-lg bg-accent/15 flex items-center justify-center">
        {(() => { const Icon = iconFor(selected.type); return <Icon className="w-6 h-6 text-accent" />; })()}
      </div>
      <div>
        <h3 className="text-lg font-semibold">{selected.name}</h3>
        <div className="text-sm text-text-tertiary">
          {labelFor(selected.type)} · {selected.page}
        </div>
        <div className="mt-1">
          <span className={`text-[10px] px-1.5 py-0.5 rounded border ${getSourceBadgeConfig(selected).color}`}>
            {getSourceBadgeConfig(selected).icon} {getSourceBadgeConfig(selected).label}
          </span>
        </div>
      </div>
    </div>
  );
}

/** 详情抽屉选择器卡片：类型标识 + 复制按钮 + 选择器全文 */
function ElementSelectorCard({ selected, copied, onCopy }: {
  selected: ElementItem;
  copied: boolean;
  onCopy: (el: ElementItem) => void;
}) {
  return (
    <div>
      <label className="text-xs font-medium text-text-tertiary block mb-1.5">选择器</label>
      <div className="bg-bg-elevated rounded-lg border border-border/60 overflow-hidden">
        <div className="flex items-center justify-between px-3 py-2 border-b border-border/30 text-xs text-text-tertiary">
          <div className="flex items-center gap-1.5">
            <Hash className="w-3 h-3" />
            {selected.selectorType}
          </div>
          <button
            onClick={() => onCopy(selected)}
            className="text-accent hover:text-accent-hover transition-colors"
          >
            {copied ? "已复制" : "复制"}
          </button>
        </div>
        <pre className="p-3 text-sm text-accent font-mono overflow-x-auto">{selected.selector}</pre>
      </div>
    </div>
  );
}

/** 详情抽屉使用统计：使用次数 + 创建时间 */
function ElementUsageStats({ selected }: { selected: ElementItem }) {
  return (
    <div>
      <label className="text-xs font-medium text-text-tertiary block mb-1.5">使用统计</label>
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-bg-elevated/50 rounded-lg p-3">
          <div className="text-xs text-text-tertiary mb-1">使用次数</div>
          <div className="text-lg font-bold">{selected.usageCount}</div>
        </div>
        <div className="bg-bg-elevated/50 rounded-lg p-3">
          <div className="text-xs text-text-tertiary mb-1">创建时间</div>
          <div className="text-sm font-medium">
            {new Date(selected.createdAt).toLocaleDateString("zh-CN")}
          </div>
        </div>
      </div>
    </div>
  );
}

/** 详情抽屉操作区：编辑 + 删除按钮 */
function ElementDetailActions({ onEdit, onDelete }: { onEdit: () => void; onDelete: () => void }) {
  return (
    <div className="pt-3 border-t border-border/60 flex items-center gap-2">
      <button className="btn-secondary flex-1 justify-center" onClick={onEdit}>
        <Edit className="w-4 h-4" />编辑元素
      </button>
      <button
        onClick={onDelete}
        className="px-3 py-2 rounded-lg border border-danger/30 text-danger hover:bg-danger/10 transition-colors"
        title="删除"
      >
        <Trash2 className="w-4 h-4" />
      </button>
    </div>
  );
}

/** 元素详情抽屉：只读展示 + 复制/编辑/删除操作（经回调上抛） */
function ElementDetailDrawer({
  selected, copied, onCopy, onClose, onEdit, onDelete,
}: {
  selected: ElementItem;
  copied: boolean;
  onCopy: (el: ElementItem) => void;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex justify-end" onClick={onClose}>
      <div
        className="w-[480px] bg-bg-card h-full border-l border-border/60 overflow-y-auto animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        <ElementDrawerHeader onClose={onClose} />
        <div className="p-6 space-y-5">
          <ElementDetailIdentity selected={selected} />

          <div>
            <label className="text-xs font-medium text-text-tertiary block mb-1.5">描述</label>
            <p className="text-sm text-text-secondary">{selected.description}</p>
          </div>

          <ElementSelectorCard selected={selected} copied={copied} onCopy={onCopy} />

          {selected.sampleValue && (
            <div>
              <label className="text-xs font-medium text-text-tertiary block mb-1.5">示例值</label>
              <code className="block bg-bg-elevated rounded-lg px-3 py-2 text-sm font-mono">{selected.sampleValue}</code>
            </div>
          )}

          <div>
            <label className="text-xs font-medium text-text-tertiary block mb-1.5">标签</label>
            <div className="flex items-center gap-1.5 flex-wrap">
              {(selected.tags || []).map((tag) => (
                <span key={tag} className="tag bg-accent/10 text-accent">
                  <Tag className="w-2.5 h-2.5 mr-1" />
                  {tag}
                </span>
              ))}
            </div>
          </div>

          <ElementUsageStats selected={selected} />
          <ElementDetailActions onEdit={onEdit} onDelete={onDelete} />
        </div>
      </div>
    </div>
  );
}

/** 全局轻提示横幅 */
function ToastBanner({ message }: { message: string }) {
  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-bg-elevated border border-border px-4 py-2 rounded-lg shadow-lg text-sm text-text-secondary animate-fade-in z-50">
      <CheckCircle className="w-4 h-4 text-success inline mr-1.5" />
      {message}
    </div>
  );
}

/** 列表底部统计条 */
function ElementListFooter({ count }: { count: number }) {
  return (
    <div className="px-6 py-3 border-t border-border/60 flex items-center justify-between text-sm text-text-tertiary">
      <span>共 {count} 个元素</span>
      <span>全部结果</span>
    </div>
  );
}

/** 顶部头部：标题/元素总数 + 导入与新建入口按钮 */
function LibraryHeader({ total, onOpenPageImport, onOpenAutoImport, onNewElement }: {
  total: number;
  onOpenPageImport: () => void;
  onOpenAutoImport: () => void;
  onNewElement: () => void;
}) {
  return (
    <div className="px-6 py-3 border-b border-border/60 bg-bg-card flex items-center justify-between">
      <div>
        <h1 className="text-xl font-bold mb-1 flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-accent" />
          元素库
        </h1>
        <p className="text-sm text-text-tertiary">
          管理和复用页面元素选择器，共 {total} 个元素
        </p>
      </div>
      <div className="flex items-center gap-2">
        <button onClick={onOpenPageImport} className="btn-secondary">
          <Monitor className="w-4 h-4" />
          按页面导入
        </button>
        <button onClick={onOpenAutoImport} className="btn-secondary">
          <Zap className="w-4 h-4" />
          自动识别导入
        </button>
        <button onClick={onNewElement} className="btn-primary">
          <Plus className="w-4 h-4" />
          新建元素
        </button>
      </div>
    </div>
  );
}

/** 左侧边栏：页面分组 + 元素类型/来源筛选 */
function LibrarySidebar({
  elements, allPages, allTypes,
  pageFilter, setPageFilter,
  typeFilter, setTypeFilter,
  sourceFilter, setSourceFilter,
}: {
  elements: ElementItem[];
  allPages: string[];
  allTypes: ElementType[];
  pageFilter: string;
  setPageFilter: (v: string) => void;
  typeFilter: ElementType | "all";
  setTypeFilter: (v: ElementType | "all") => void;
  sourceFilter: ElementSource | "all";
  setSourceFilter: (v: ElementSource | "all") => void;
}) {
  return (
    <div className="w-56 border-r border-border/60 bg-bg-card flex flex-col overflow-hidden">
      {/* 页面分组标题 */}
      <div className="p-3 border-b border-border/60">
        <h3 className="text-xs font-medium text-text-tertiary uppercase flex items-center gap-2">
          <FolderOpen className="w-3.5 h-3.5" />
          页面分组
        </h3>
      </div>
      <PageGroupList elements={elements} allPages={allPages} pageFilter={pageFilter} setPageFilter={setPageFilter} />

      {/* 分隔 */}
      <div className="border-t border-border/60" />

      {/* 元素类型筛选 */}
      <ElementTypeFilter elements={elements} allTypes={allTypes} typeFilter={typeFilter} setTypeFilter={setTypeFilter} />

      {/* 元素来源筛选 */}
      <ElementSourceFilter elements={elements} sourceFilter={sourceFilter} setSourceFilter={setSourceFilter} />
    </div>
  );
}

/* ---------- Manual Add Dialog ---------- */

/** 侧边栏页面分组列表：全部页面 + 各页面按钮（含计数） */
function PageGroupList({ elements, allPages, pageFilter, setPageFilter }: {
  elements: ElementItem[];
  allPages: string[];
  pageFilter: string;
  setPageFilter: (v: string) => void;
}) {
  return (
    <div className="flex-1 overflow-y-auto py-1">
      <button
        onClick={() => setPageFilter("all")}
        className={`w-full text-left px-3 py-1.5 text-sm flex items-center gap-2 transition-colors ${
          pageFilter === "all"
            ? "bg-accent/10 text-accent font-medium"
            : "text-text-secondary hover:bg-bg-elevated"
        }`}
      >
        <Folder className="w-4 h-4" />
        全部页面
        <span className="ml-auto text-xs text-text-tertiary">{elements.length}</span>
      </button>
      {allPages.map((p) => {
        const count = elements.filter((e) => e.page === p).length;
        return (
          <button
            key={p}
            onClick={() => setPageFilter(p)}
            className={`w-full text-left px-3 py-1.5 text-sm flex items-center gap-2 transition-colors ${
              pageFilter === p
                ? "bg-accent/10 text-accent font-medium"
                : "text-text-secondary hover:bg-bg-elevated"
            }`}
          >
            <FolderDot className="w-4 h-4 shrink-0" />
            <span className="truncate">{p}</span>
            <span className="ml-auto text-xs text-text-tertiary">{count}</span>
          </button>
        );
      })}
    </div>
  );
}

/** 侧边栏元素类型筛选：全部 + 各类型按钮（含图标与计数） */
function ElementTypeFilter({ elements, allTypes, typeFilter, setTypeFilter }: {
  elements: ElementItem[];
  allTypes: ElementType[];
  typeFilter: ElementType | "all";
  setTypeFilter: (v: ElementType | "all") => void;
}) {
  return (
    <div className="p-3 border-b border-border/60">
      <h3 className="text-xs font-medium text-text-tertiary uppercase mb-2">元素类型</h3>
      <div className="space-y-0.5">
        <button
          onClick={() => setTypeFilter("all")}
          className={`w-full text-left px-2 py-1 rounded text-xs transition-colors ${
            typeFilter === "all" ? "bg-accent/15 text-accent" : "text-text-secondary hover:bg-bg-elevated"
          }`}
        >
          全部 ({elements.length})
        </button>
        {allTypes.map((type) => {
          const count = elements.filter((e) => e.type === type).length;
          const Icon = iconFor(type);
          return (
            <button
              key={type}
              onClick={() => setTypeFilter(type)}
              className={`w-full text-left px-2 py-1 rounded text-xs flex items-center gap-1.5 transition-colors ${
                typeFilter === type
                  ? "bg-accent/15 text-accent"
                  : "text-text-secondary hover:bg-bg-elevated"
              }`}
            >
              <Icon className="w-3 h-3" />
              {elementTypeLabels[type]}
              <span className="ml-auto text-text-tertiary">{count}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** 侧边栏元素来源筛选：全部来源 + 各来源按钮（含图标与计数） */
function ElementSourceFilter({ elements, sourceFilter, setSourceFilter }: {
  elements: ElementItem[];
  sourceFilter: ElementSource | "all";
  setSourceFilter: (v: ElementSource | "all") => void;
}) {
  return (
    <div className="p-3">
      <h3 className="text-xs font-medium text-text-tertiary uppercase mb-2">元素来源</h3>
      <div className="space-y-0.5">
        <button
          onClick={() => setSourceFilter("all")}
          className={`w-full text-left px-2 py-1 rounded text-xs transition-colors ${
            sourceFilter === "all" ? "bg-accent/15 text-accent" : "text-text-secondary hover:bg-bg-elevated"
          }`}
        >
          全部来源
        </button>
        {(Object.keys(elementSourceLabels) as ElementSource[]).map((src) => {
          const cfg = elementSourceLabels[src];
          const count = elements.filter((e) => e.source === src).length;
          return (
            <button
              key={src}
              onClick={() => setSourceFilter(src)}
              className={`w-full text-left px-2 py-1 rounded text-xs flex items-center gap-2 transition-colors ${
                sourceFilter === src
                  ? "bg-accent/15 text-accent"
                  : "text-text-secondary hover:bg-bg-elevated"
              }`}
            >
              <span className="w-4 text-center">{cfg.icon}</span>
              <span className="truncate">{cfg.label}</span>
              <span className="ml-auto text-text-tertiary">{count}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- Manual Add Dialog (组件定义) ---------- */

function ManualAddDialog({
  initial,
  onClose,
  onAdd,
}: {
  initial: ElementItem | null;
  onClose: () => void;
  onAdd: (el: ElementItem) => Promise<boolean>;
}) {
  const [name, setName] = useState(initial?.name || "");
  const [type, setType] = useState<ElementType>(initial?.type || "button");
  const [selector, setSelector] = useState(initial?.selector || "");
  const [selectorType, setSelectorType] = useState<"css" | "xpath" | "text" | "role">(initial?.selectorType || "css");
  const [page, setPage] = useState(initial?.page || "");
  const [description, setDescription] = useState(initial?.description || "");
  const [tags, setTags] = useState((initial?.tags || []).join(", "));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    if (!isManualElementValid(name, selector)) return;
    const newEl = buildManualElement(initial, { name, type, selector, selectorType, page, description, tags });
    setSaving(true);
    setError(null);
    const ok = await onAdd(newEl);
    if (!ok) setError("保存失败，请检查后端服务");
    setSaving(false);
  };

  const canSubmit = name.trim() && selector.trim();

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center" onClick={onClose}>
      <div
        className="w-[560px] bg-bg-card rounded-xl border border-border/60 shadow-2xl animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        <ManualDialogHeader isEdit={Boolean(initial)} onClose={onClose} />

        <ManualElementFormFields
          name={name} setName={setName}
          type={type} setType={setType}
          selectorType={selectorType} setSelectorType={setSelectorType}
          selector={selector} setSelector={setSelector}
          page={page} setPage={setPage}
          tags={tags} setTags={setTags}
          description={description} setDescription={setDescription}
        />

        {error && <div className="px-6 pb-2 text-sm text-danger">{error}</div>}
        <ManualDialogFooter isEdit={Boolean(initial)} canSubmit={Boolean(canSubmit)} saving={saving} onSubmit={handleSubmit} onClose={onClose} />
      </div>
    </div>
  );
}

/** 手动新增弹窗头部：标题 + 关闭按钮 */
function ManualDialogHeader({ isEdit, onClose }: { isEdit: boolean; onClose: () => void }) {
  return (
    <div className="flex items-center justify-between px-6 py-4 border-b border-border/60">
      <div className="flex items-center gap-2">
        <Edit className="w-5 h-5 text-accent" />
        <h2 className="text-lg font-semibold">{isEdit ? "编辑元素" : "手动添加元素"}</h2>
      </div>
      <button onClick={onClose} className="p-1 rounded hover:bg-bg-elevated">
        <X className="w-5 h-5" />
      </button>
    </div>
  );
}

/** 手动新增弹窗表单字段行（名称/类型/选择器/页面/标签/描述，受控值经 props 双向传递） */
function ManualElementFormFields({
  name, setName, type, setType,
  selectorType, setSelectorType,
  selector, setSelector,
  page, setPage, tags, setTags,
  description, setDescription,
}: {
  name: string; setName: (v: string) => void;
  type: ElementType; setType: (v: ElementType) => void;
  selectorType: "css" | "xpath" | "text" | "role";
  setSelectorType: (v: "css" | "xpath" | "text" | "role") => void;
  selector: string; setSelector: (v: string) => void;
  page: string; setPage: (v: string) => void;
  tags: string; setTags: (v: string) => void;
  description: string; setDescription: (v: string) => void;
}) {
  return (
    <div className="p-6 space-y-4">
      <ManualNameTypeRow name={name} setName={setName} type={type} setType={setType} />
      <ManualSelectorRow selectorType={selectorType} setSelectorType={setSelectorType} selector={selector} setSelector={setSelector} />
      <ManualPageTagsRow page={page} setPage={setPage} tags={tags} setTags={setTags} />
      <ManualDescriptionField description={description} setDescription={setDescription} />
    </div>
  );
}

/** 名称 + 类型下拉（双列布局） */
function ManualNameTypeRow({ name, setName, type, setType }: {
  name: string; setName: (v: string) => void;
  type: ElementType; setType: (v: ElementType) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <div>
        <label className="text-xs font-medium text-text-tertiary block mb-1.5">元素名称 *</label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="如: 登录按钮"
          className="input"
        />
      </div>
      <div>
        <label className="text-xs font-medium text-text-tertiary block mb-1.5">元素类型</label>
        <select
          value={type}
          onChange={(e) => setType(e.target.value as ElementType)}
          className="input cursor-pointer"
        >
          {(Object.entries(elementTypeLabels) as [ElementType, string][]).map(([key, label]) => (
            <option key={key} value={key}>{label}</option>
          ))}
        </select>
      </div>
    </div>
  );
}

/** 选择器类型下拉 + 选择器输入 */
function ManualSelectorRow({ selectorType, setSelectorType, selector, setSelector }: {
  selectorType: "css" | "xpath" | "text" | "role";
  setSelectorType: (v: "css" | "xpath" | "text" | "role") => void;
  selector: string; setSelector: (v: string) => void;
}) {
  return (
    <div>
      <label className="text-xs font-medium text-text-tertiary block mb-1.5">选择器 *</label>
      <div className="flex gap-2">
        <select
          value={selectorType}
          onChange={(e) => setSelectorType(e.target.value as "css" | "xpath" | "text" | "role")}
          className="input w-32 cursor-pointer"
        >
          <option value="css">CSS</option>
          <option value="xpath">XPath</option>
          <option value="text">Text</option>
          <option value="role">Role</option>
        </select>
        <input
          type="text"
          value={selector}
          onChange={(e) => setSelector(e.target.value)}
          placeholder="如: button[type='submit']"
          className="input flex-1 font-mono"
        />
      </div>
    </div>
  );
}

/** 所属页面 + 标签输入（双列布局） */
function ManualPageTagsRow({ page, setPage, tags, setTags }: {
  page: string; setPage: (v: string) => void;
  tags: string; setTags: (v: string) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <div>
        <label className="text-xs font-medium text-text-tertiary block mb-1.5">所属页面</label>
        <input
          type="text"
          value={page}
          onChange={(e) => setPage(e.target.value)}
          placeholder="如: 登录页"
          className="input"
        />
      </div>
      <div>
        <label className="text-xs font-medium text-text-tertiary block mb-1.5">标签 (逗号分隔)</label>
        <input
          type="text"
          value={tags}
          onChange={(e) => setTags(e.target.value)}
          placeholder="如: P0, 登录"
          className="input"
        />
      </div>
    </div>
  );
}

/** 描述多行输入 */
function ManualDescriptionField({ description, setDescription }: {
  description: string; setDescription: (v: string) => void;
}) {
  return (
    <div>
      <label className="text-xs font-medium text-text-tertiary block mb-1.5">描述</label>
      <textarea
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="简要描述这个元素的用途..."
        rows={3}
        className="input resize-none"
      />
    </div>
  );
}

/** 手动新增弹窗底部：取消/提交按钮 */
function ManualDialogFooter({ isEdit, canSubmit, saving, onSubmit, onClose }: {
  isEdit: boolean;
  canSubmit: boolean;
  saving: boolean;
  onSubmit: () => void;
  onClose: () => void;
}) {
  return (
    <div className="px-6 py-4 border-t border-border/60 flex items-center justify-end gap-2">
      <button onClick={onClose} className="btn-secondary">取消</button>
      <button
        onClick={onSubmit}
        disabled={!canSubmit || saving}
        className="btn-primary disabled:opacity-50"
      >
        <Plus className="w-4 h-4" />
        {saving ? "保存中..." : isEdit ? "保存更改" : "添加元素"}
      </button>
    </div>
  );
}

/** 主区工具栏：全选/搜索/批量操作/过滤统计/视图切换 */
function LibraryToolbar({
  allFilteredSelected, onToggleSelectAll,
  search, onSearchChange,
  selectedCount, batchDeleting, onBatchDelete,
  filteredCount, totalCount,
  viewMode, setViewMode,
}: {
  allFilteredSelected: boolean;
  onToggleSelectAll: () => void;
  search: string;
  onSearchChange: (v: string) => void;
  selectedCount: number;
  batchDeleting: boolean;
  onBatchDelete: () => void;
  filteredCount: number;
  totalCount: number;
  viewMode: "grid" | "list";
  setViewMode: (v: "grid" | "list") => void;
}) {
  return (
    <div className="px-6 py-3 border-b border-border/60 flex items-center gap-3 bg-bg-card flex-wrap">
      <ToolbarSelectAndSearch
        allFilteredSelected={allFilteredSelected}
        onToggleSelectAll={onToggleSelectAll}
        search={search}
        onSearchChange={onSearchChange}
      />
      {selectedCount > 0 && (
        <BatchDeleteButton selectedCount={selectedCount} batchDeleting={batchDeleting} onBatchDelete={onBatchDelete} />
      )}
      <div className="flex items-center gap-2 text-xs text-text-tertiary">
        <Filter className="w-4 h-4" />
        已过滤 {filteredCount} / {totalCount}
      </div>
      <div className="flex-1" />
      <ViewModeSwitcher viewMode={viewMode} setViewMode={setViewMode} />
    </div>
  );
}

/** 工具栏左侧：全选按钮 + 搜索输入框 */
function ToolbarSelectAndSearch({ allFilteredSelected, onToggleSelectAll, search, onSearchChange }: {
  allFilteredSelected: boolean;
  onToggleSelectAll: () => void;
  search: string;
  onSearchChange: (v: string) => void;
}) {
  return (
    <>
      {/* 全选 */}
      <button
        onClick={onToggleSelectAll}
        className="btn-ghost p-1.5 shrink-0"
        title={allFilteredSelected ? "取消全选" : "全选"}
      >
        {allFilteredSelected ? (
          <CheckSquare className="w-4 h-4 text-accent" />
        ) : (
          <Square className="w-4 h-4 text-text-tertiary" />
        )}
      </button>
      <div className="relative flex-1 max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-tertiary" />
        <input
          type="text"
          placeholder="搜索元素名称、选择器、描述..."
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          className="input pl-10"
        />
      </div>
    </>
  );
}

/** 批量删除按钮（含进行中 spinner） */
function BatchDeleteButton({ selectedCount, batchDeleting, onBatchDelete }: {
  selectedCount: number;
  batchDeleting: boolean;
  onBatchDelete: () => void;
}) {
  return (
    <div className="flex items-center gap-1.5 animate-fade-in">
      <span className="text-xs text-text-tertiary mr-1">已选 {selectedCount}</span>
      <button
        onClick={onBatchDelete}
        disabled={batchDeleting}
        className="px-3 py-1.5 rounded-lg border border-danger/30 text-danger text-xs hover:bg-danger/10 transition-colors flex items-center gap-1"
      >
        {batchDeleting ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : (
          <Trash2 className="w-3.5 h-3.5" />
        )}
        批量删除
      </button>
    </div>
  );
}

/** 网格/列表视图切换按钮组 */
function ViewModeSwitcher({ viewMode, setViewMode }: {
  viewMode: "grid" | "list";
  setViewMode: (v: "grid" | "list") => void;
}) {
  return (
    <div className="flex items-center gap-1 bg-bg rounded-lg border border-border/60 p-0.5">
      <button
        onClick={() => setViewMode("grid")}
        className={`p-1.5 rounded-md transition-colors ${
          viewMode === "grid" ? "bg-accent text-white" : "text-text-tertiary hover:text-text"
        }`}
      >
        <Grid3X3 className="w-4 h-4" />
      </button>
      <button
        onClick={() => setViewMode("list")}
        className={`p-1.5 rounded-md transition-colors ${
          viewMode === "list" ? "bg-accent text-white" : "text-text-tertiary hover:text-text"
        }`}
      >
        <List className="w-4 h-4" />
      </button>
    </div>
  );
}

/* ---------- Auto Import Dialog ---------- */

// 自动识别端点（endpoints.ts 归属 api 层只读，这里本地定义所需常量）
const AUTO_DETECT_ENDPOINTS = {
  open: "/api/auto-detect/open",
  scan: (id: string) => `/api/auto-detect/scan/${id}`,
  elements: (id: string) => `/api/auto-detect/elements/${id}`,
  close: (id: string) => `/api/auto-detect/close/${id}`,
};

/** 从 localStorage 取上次导入的页面 URL（读后即清，取不到用默认示例地址） */
function initAutoImportUrl(): string {
  const saved = localStorage.getItem("pageImportUrl");
  if (saved) {
    localStorage.removeItem("pageImportUrl");
    return saved;
  }
  return "https://staging.example.com";
}

/** Step 1：请求后端打开浏览器并建立识别会话 */
async function openBrowserSession(url: string, headless: boolean) {
  const res = await post<{ sessionId: string }>(AUTO_DETECT_ENDPOINTS.open, { url, headless });
  if (!res.ok) return { ok: false as const, error: res.error || "启动浏览器失败" };
  return { ok: true as const, sessionId: res.data?.sessionId || null };
}

/** 拉取当前会话已识别的元素列表（无结果或失败返回 null） */
async function fetchDetectedElements(sessionId: string) {
  const res = await get<{ elements: DetectedElement[] }>(AUTO_DETECT_ENDPOINTS.elements(sessionId));
  if (!res.ok) return null;
  const elements = res.data?.elements;
  return elements && elements.length > 0 ? elements : null;
}

/** 服务端强制扫描当前页面（返回元素与去重统计，失败返回 error） */
async function scanPageElements(sessionId: string) {
  const res = await post<{ elements: DetectedElement[]; totalFound: number; afterDedup: number }>(AUTO_DETECT_ENDPOINTS.scan(sessionId));
  if (!res.ok) return { ok: false as const, error: res.error || "Scan failed" };
  return { ok: true as const, elements: res.data?.elements || [], totalFound: res.data?.totalFound ?? 0, afterDedup: res.data?.afterDedup ?? 0 };
}

/** 收集勾选的识别结果并映射为待导入元素 */
function collectImportItems(
  detected: DetectedElement[],
  imported: Record<string, string>,
  pageName: string,
  sourceUrl: string
) {
  return detected
    .filter((d) => d.checked)
    .map((d) => buildImportElement(d, imported, pageName, sourceUrl));
}

/** 识别结果统一置为勾选态 */
function markAllChecked(elements: DetectedElement[]): DetectedElement[] {
  return elements.map((d) => ({ ...d, checked: true }));
}

/** 关闭自动识别浏览器会话（sessionId 为空时跳过） */
async function closeDetectSession(sessionId: string | null) {
  if (sessionId) await post(AUTO_DETECT_ENDPOINTS.close(sessionId));
}

/** 自动识别生命周期 hook：ready 步骤定时轮询；会话变化/卸载时关闭浏览器 */
function useAutoDetectLifecycle(step: string, sessionId: string | null, pollElements: () => void) {
  /** Polling interval when in "ready" step */
  useEffect(() => {
    if (step !== "ready" || !sessionId) return;
    const interval = setInterval(pollElements, 1500);
    return () => clearInterval(interval);
  }, [step, sessionId]);
  /** Cleanup on unmount */
  useEffect(() => () => { void closeDetectSession(sessionId); }, [sessionId]);
}

/** 自动识别会话 hook：浏览器会话建立/轮询/强制扫描/关闭（error 状态由调用方持有） */
function useAutoDetectSession({ onClose, onError }: {
  onClose: () => void;
  onError: (msg: string | null) => void;
}) {
  const [step, setStep] = useState<"url" | "opening" | "ready" | "results">("url");
  const [url, setUrl] = useState(initAutoImportUrl);
  const [headless, setHeadless] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [detected, setDetected] = useState<DetectedElement[]>([]);
  const [dedupStats, setDedupStats] = useState<{ totalFound: number; afterDedup: number } | null>(null);

  /** Step 1 → open browser */
  const startDetection = async () => {
    setStep("opening");
    onError(null);
    const result = await openBrowserSession(url, headless);
    if (!result.ok) { onError(result.error); setStep("url"); return; }
    setSessionId(result.sessionId);
    setStep("ready");
  };

  /** Poll for scan results */
  const pollElements = async () => {
    if (!sessionId) return;
    const elements = await fetchDetectedElements(sessionId);
    if (!elements) return;
    setDetected(markAllChecked(elements));
    setStep("results");
  };

  /** Manually trigger server-side scan */
  const triggerScan = async () => {
    if (!sessionId) return;
    setStep("ready"); // keep ready but show loading toast via state
    const result = await scanPageElements(sessionId);
    if (!result.ok) { onError(result.error); return; }
    setDetected(markAllChecked(result.elements));
    setDedupStats({ totalFound: result.totalFound, afterDedup: result.afterDedup });
    setStep("results");
  };

  const closeBrowser = async () => {
    await closeDetectSession(sessionId);
    onClose();
  };

  /** 结果页重新识别：回到 ready 步骤并清空已识别列表 */
  const restart = () => {
    setStep("ready");
    setDetected([]);
    setDedupStats(null);
  };

  useAutoDetectLifecycle(step, sessionId, () => { void pollElements(); });

  return { step, url, setUrl, headless, setHeadless, sessionId, detected, setDetected, dedupStats, startDetection, pollElements, triggerScan, closeBrowser, restart };
}

/** 识别结果勾选与导入 hook：单选/全选/重命名/确认导入（error 由调用方持有） */
function useAutoImportPick({ detected, setDetected, url, onImport, onError }: {
  detected: DetectedElement[];
  setDetected: (items: DetectedElement[]) => void;
  url: string;
  onImport: (elements: ElementItem[]) => Promise<{ ok: boolean; error?: string }>;
  onError: (msg: string) => void;
}) {
  const [pageName, setPageName] = useState("首页");
  const [imported, setImported] = useState<{ [id: string]: string }>({});
  const [deselectedAll, setDeselectedAll] = useState(false);
  const [saving, setSaving] = useState(false);

  const toggleElement = (id: string) => {
    setDetected(detected.map((d) => (d.id === id ? { ...d, checked: !d.checked } : d)));
  };

  const toggleAll = () => {
    const next = !deselectedAll;
    setDeselectedAll(next);
    setDetected(detected.map((d) => ({ ...d, checked: !next })));
  };

  const updateName = (id: string, name: string) => {
    setImported((prev) => ({ ...prev, [id]: name }));
  };

  const confirmImport = async () => {
    if (isAutoDetectedEmpty(detected)) return;
    const toImport = collectImportItems(detected, imported, pageName, url);
    setSaving(true);
    onError(null);
    const result = await onImport(toImport);
    if (!result.ok) onError(result.error || "导入失败");
    setSaving(false);
  };

  const selectedCount = detected.filter((d) => d.checked).length;
  return { pageName, setPageName, imported, deselectedAll, toggleElement, toggleAll, updateName, confirmImport, selectedCount, saving };
}

/** 自动识别弹窗头部：标题 + 关闭按钮 */
function AutoDialogHeader({ onClose }: { onClose: () => void }) {
  return (
    <div className="flex items-center justify-between px-6 py-4 border-b border-border/60">
      <div className="flex items-center gap-2">
        <Zap className="w-5 h-5 text-accent" />
        <h2 className="text-lg font-semibold">自动识别页面元素</h2>
      </div>
      <button onClick={onClose} className="p-1 rounded hover:bg-bg-elevated">
        <X className="w-5 h-5" />
      </button>
    </div>
  );
}

/** 自动识别弹窗错误横幅（可关闭） */
function AutoErrorBanner({ error, onDismiss }: { error: string; onDismiss: () => void }) {
  return (
    <div className="mx-6 mt-3 px-4 py-2.5 bg-danger/10 border border-danger/30 rounded-lg text-sm text-danger flex items-center justify-between">
      <span>{error}</span>
      <button onClick={onDismiss} className="p-0.5 hover:bg-danger/10 rounded">
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

/** 自动识别 Step 1：URL 输入与浏览器模式选择 */
function AutoUrlStep({ url, setUrl, headless, setHeadless, onStart }: {
  url: string;
  setUrl: (v: string) => void;
  headless: boolean;
  setHeadless: (v: boolean) => void;
  onStart: () => void;
}) {
  return (
    <div className="p-6 space-y-5">
      <div className="bg-bg-elevated/50 rounded-lg p-4 border border-border/60">
        <div className="flex items-center gap-2 mb-3 text-sm font-medium">
          <Globe className="w-4 h-4 text-accent" />
          输入要识别的页面 URL
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            className="input flex-1"
            placeholder="https://..."
          />
          <button onClick={onStart} className="btn-primary">
            <Play className="w-4 h-4" />
            打开浏览器
          </button>
        </div>
        <AutoHeadlessToggle headless={headless} setHeadless={setHeadless} />
      </div>
      <AutoDetectStepsGuide />
      <AutoDetectTips />
    </div>
  );
}

/** 浏览器无头/有头模式切换 */
function AutoHeadlessToggle({ headless, setHeadless }: {
  headless: boolean;
  setHeadless: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center gap-3 mt-3 pt-3 border-t border-border/30">
      <span className="text-xs text-text-tertiary">浏览器模式:</span>
      <label className="flex items-center gap-2 cursor-pointer">
        <div
          onClick={() => setHeadless(!headless)}
          className={`relative w-10 h-5 rounded-full transition-colors ${
            headless ? "bg-accent" : "bg-bg-elevated border border-border/60"
          }`}
        >
          <div
            className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform shadow ${
              headless ? "left-5" : "left-0.5"
            }`}
          />
        </div>
        <span className="text-xs text-text-secondary">
          {headless ? (
            <span className="flex items-center gap-1"><Square className="w-3 h-3" />无头模式</span>
          ) : (
            <span className="flex items-center gap-1"><Eye className="w-3 h-3" />有头模式</span>
          )}
        </span>
      </label>
      <span className="text-[10px] text-text-tertiary">
        {headless ? "后台运行，不可见" : "打开可见浏览器窗口"}
      </span>
    </div>
  );
}

/** 自动识别四步操作指引 */
function AutoDetectStepsGuide() {
  return (
    <div className="space-y-2 text-sm text-text-secondary">
      <div className="flex items-center gap-2">
        <div className="w-6 h-6 rounded-full bg-accent/15 flex items-center justify-center text-xs font-bold text-accent">1</div>
        输入目标页面 URL，选择浏览器模式，点击「打开浏览器」
      </div>
      <div className="flex items-center gap-2">
        <div className="w-6 h-6 rounded-full bg-accent/15 flex items-center justify-center text-xs font-bold text-accent">2</div>
        浏览器打开后，页面右下角会出现「识别元素」悬浮按钮
      </div>
      <div className="flex items-center gap-2">
        <div className="w-6 h-6 rounded-full bg-accent/15 flex items-center justify-center text-xs font-bold text-accent">3</div>
        点击悬浮按钮，系统自动扫描页面元素并回传结果
      </div>
      <div className="flex items-center gap-2">
        <div className="w-6 h-6 rounded-full bg-accent/15 flex items-center justify-center text-xs font-bold text-accent">4</div>
        选择需要导入的元素，确认名称后一键导入元素库
      </div>
    </div>
  );
}

/** 自动识别支持范围提示 */
function AutoDetectTips() {
  return (
    <div className="bg-warning/10 border border-warning/30 rounded-lg p-3 text-xs text-warning/80">
      <div className="font-medium mb-1">💡 识别建议</div>
      支持识别: 按钮、输入框、链接、图片、下拉框、复选框、容器等。有头模式下可在浏览器中手动操作（登录等）后再点击识别。
    </div>
  );
}

/** 自动识别 Step 2：浏览器启动中 */
function AutoOpeningStep({ headless, url }: { headless: boolean; url: string }) {
  return (
    <div className="p-12 flex flex-col items-center justify-center gap-4">
      <div className="relative">
        <div className="w-16 h-16 rounded-full bg-accent/15 flex items-center justify-center animate-pulse">
          <Globe className="w-8 h-8 text-accent" />
        </div>
      </div>
      <div className="text-center">
        <div className="text-lg font-semibold mb-1">正在启动浏览器...</div>
        <div className="text-sm text-text-tertiary">{headless ? "无头模式" : "有头模式"} · 加载 {url}</div>
      </div>
      <div className="w-48 h-1 bg-bg-elevated rounded-full overflow-hidden">
        <div className="h-full bg-accent rounded-full animate-pulse" style={{ width: "70%" }} />
      </div>
    </div>
  );
}

/** 自动识别 Step 3：浏览器已打开，等待用户点击悬浮按钮 */
function AutoReadyStep({ onTriggerScan, onPoll, onCloseBrowser }: {
  onTriggerScan: () => void;
  onPoll: () => void;
  onCloseBrowser: () => void;
}) {
  return (
    <div className="p-8 flex flex-col items-center justify-center gap-5">
      <div className="w-20 h-20 rounded-full bg-success/15 flex items-center justify-center">
        <CheckCircle className="w-10 h-10 text-success" />
      </div>
      <div className="text-center space-y-2">
        <div className="text-lg font-semibold">浏览器已打开</div>
        <div className="text-sm text-text-tertiary max-w-md">
          页面右下角已注入 <span className="text-accent font-medium">🔍 识别元素</span> 悬浮按钮。
          <br />
          请在浏览器中点击该按钮来识别页面元素，或使用下方按钮触发。
        </div>
      </div>

      <div className="flex items-center gap-3">
        <button onClick={onTriggerScan} className="btn-primary">
          <Zap className="w-4 h-4" />
          服务端强制扫描
        </button>
        <button
          onClick={onPoll}
          className="btn-secondary"
        >
          <Download className="w-4 h-4" />
          拉取识别结果
        </button>
      </div>

      <div className="flex items-center gap-2 text-xs text-text-tertiary">
        <span className="w-1.5 h-1.5 bg-success rounded-full animate-pulse" />
        等待用户在浏览器中操作...
      </div>

      <div className="flex items-center gap-2 mt-2">
        <button onClick={onCloseBrowser} className="text-xs text-text-tertiary hover:text-danger transition-colors">
          关闭浏览器并取消
        </button>
      </div>
    </div>
  );
}

/** 自动识别 Step 4 聚合层：结果头部 + 页面名工具条 + 结果列表 + 导入底栏 */
function AutoResultsStep({
  detected, dedupStats, url,
  pageName, setPageName, imported,
  deselectedAll, onToggleAll,
  selectedCount, saving,
  onToggleElement, onRename,
  onConfirm, onRestart, onCloseBrowser,
}: {
  detected: DetectedElement[];
  dedupStats: { totalFound: number; afterDedup: number } | null;
  url: string;
  pageName: string;
  setPageName: (v: string) => void;
  imported: { [id: string]: string };
  deselectedAll: boolean;
  onToggleAll: () => void;
  selectedCount: number;
  saving: boolean;
  onToggleElement: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onConfirm: () => void;
  onRestart: () => void;
  onCloseBrowser: () => void;
}) {
  return (
    <>
      <AutoResultsHeader
        total={detected.length}
        dedupStats={dedupStats}
        deselectedAll={deselectedAll}
        selectedCount={selectedCount}
        onToggleAll={onToggleAll}
      />
      <AutoResultsToolbar pageName={pageName} setPageName={setPageName} url={url} onRestart={onRestart} />
      <AutoResultsList detected={detected} imported={imported} onToggleElement={onToggleElement} onRename={onRename} />
      <AutoResultsFooter selectedCount={selectedCount} saving={saving} onCloseBrowser={onCloseBrowser} onConfirm={onConfirm} />
    </>
  );
}

/** 识别结果头部：总数/去重统计 + 全选切换 */
function AutoResultsHeader({ total, dedupStats, deselectedAll, selectedCount, onToggleAll }: {
  total: number;
  dedupStats: { totalFound: number; afterDedup: number } | null;
  deselectedAll: boolean;
  selectedCount: number;
  onToggleAll: () => void;
}) {
  return (
    <div className="px-6 py-3 border-b border-border/60 flex items-center justify-between">
      <div className="flex items-center gap-2 text-sm">
        <CheckCircle className="w-4 h-4 text-success" />
        识别完成，共检测到 <span className="font-semibold text-accent">{total}</span> 个元素
        {dedupStats && dedupStats.totalFound > dedupStats.afterDedup && (
          <span className="text-xs text-text-tertiary">
            （原始 {dedupStats.totalFound} 个，已按选择器去重）
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        <button
          onClick={onToggleAll}
          className="text-xs text-text-tertiary hover:text-text transition-colors"
        >
          {deselectedAll ? "全选" : "全不选"}
        </button>
        <span className="text-xs text-text-tertiary">已选 {selectedCount} 个</span>
      </div>
    </div>
  );
}

/** 识别结果工具条：页面名称输入 + 当前 URL + 重新识别 */
function AutoResultsToolbar({ pageName, setPageName, url, onRestart }: {
  pageName: string;
  setPageName: (v: string) => void;
  url: string;
  onRestart: () => void;
}) {
  return (
    <div className="px-6 py-3 border-b border-border/60 flex items-center gap-3">
      <label className="text-xs font-medium text-text-tertiary">页面名称</label>
      <input
        type="text"
        value={pageName}
        onChange={(e) => setPageName(e.target.value)}
        className="input text-sm py-1.5 flex-1 max-w-48"
        placeholder="如: 首页"
      />
      <span className="text-xs text-text-tertiary truncate">{url}</span>
      <button
        onClick={onRestart}
        className="text-xs text-accent hover:text-accent-hover ml-auto"
      >
        重新识别
      </button>
    </div>
  );
}

/** 识别结果列表：滚动区域 + 结果条目 */
function AutoResultsList({ detected, imported, onToggleElement, onRename }: {
  detected: DetectedElement[];
  imported: { [id: string]: string };
  onToggleElement: (id: string) => void;
  onRename: (id: string, name: string) => void;
}) {
  return (
    <div className="flex-1 overflow-y-auto px-6 py-3 space-y-2">
      {detected.map((d) => (
        <AutoResultItem
          key={d.id}
          d={d}
          name={imported[d.id] || d.suggestedName}
          onToggle={() => onToggleElement(d.id)}
          onRename={onRename}
        />
      ))}
    </div>
  );
}

/** 单条识别结果：勾选 + 类型图标 + 可编辑名称 + 选择器与描述 */
function AutoResultItem({ d, name, onToggle, onRename }: {
  d: DetectedElement;
  name: string;
  onToggle: () => void;
  onRename: (id: string, name: string) => void;
}) {
  const Icon = iconFor(d.type);
  const selected = d.checked;
  return (
    <div
      className={`p-3 rounded-lg border transition-all ${
        selected ? "bg-accent/5 border-accent/30" : "bg-bg-elevated/30 border-border/60"
      }`}
    >
      <div className="flex items-center gap-3">
        <button
          onClick={onToggle}
          className={`w-5 h-5 rounded flex items-center justify-center border transition-colors ${
            selected
              ? "bg-accent border-accent text-white"
              : "border-border/60 text-transparent hover:border-text-tertiary"
          }`}
        >
          <CheckCircle className="w-3.5 h-3.5" />
        </button>
        <div className="w-7 h-7 rounded bg-bg-elevated flex items-center justify-center shrink-0">
          <Icon className="w-4 h-4 text-accent" />
        </div>
        <div className="flex-1 min-w-0">
          <AutoResultNameRow d={d} name={name} onRename={onRename} />
          <code className="block text-xs text-accent font-mono bg-bg/60 px-2 py-1 rounded truncate">
            {d.selector}
          </code>
          {d.description && (
            <div className="text-xs text-text-tertiary mt-1">{d.description}</div>
          )}
        </div>
      </div>
    </div>
  );
}

/** 识别结果条目名称行：可编辑名称输入 + 类型/标签徽标 */
function AutoResultNameRow({ d, name, onRename }: {
  d: DetectedElement;
  name: string;
  onRename: (id: string, name: string) => void;
}) {
  return (
    <div className="flex items-center gap-2 mb-1">
      <input
        type="text"
        value={name}
        onChange={(e) => onRename(d.id, e.target.value)}
        className="bg-transparent border-none outline-none text-sm font-medium text-text w-full min-w-0 truncate"
        placeholder="输入元素名称"
      />
      <span className="text-[10px] px-1.5 py-0.5 rounded bg-bg-elevated text-text-tertiary shrink-0">
        {labelFor(d.type)}
      </span>
      {d.tag && (
        <span className="text-[10px] px-1.5 py-0.5 rounded bg-accent/10 text-accent shrink-0">
          {d.tag}
        </span>
      )}
    </div>
  );
}

/** 识别结果底栏：导入数量提示 + 取消/确认按钮 */
function AutoResultsFooter({ selectedCount, saving, onCloseBrowser, onConfirm }: {
  selectedCount: number;
  saving: boolean;
  onCloseBrowser: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="px-6 py-4 border-t border-border/60 flex items-center justify-between bg-bg-elevated/30">
      <div className="text-xs text-text-tertiary">
        将导入 <span className="text-accent font-semibold">{selectedCount}</span> 个元素到元素库
      </div>
      <div className="flex items-center gap-2">
        <button onClick={onCloseBrowser} className="btn-secondary">取消</button>
        <button
          onClick={onConfirm}
          disabled={selectedCount === 0 || saving}
          className="btn-primary disabled:opacity-50"
        >
          <Download className="w-4 h-4" />
          {saving ? "导入中..." : `确认导入 (${selectedCount})`}
        </button>
      </div>
    </div>
  );
}

/** 自动识别弹窗聚合状态 hook：错误横幅 + 识别会话 + 结果勾选三层状态收口 */
function useAutoDialogState(onClose: () => void, onImport: (elements: ElementItem[]) => Promise<{ ok: boolean; error?: string }>) {
  const [error, setError] = useState<string | null>(null);
  const session = useAutoDetectSession({ onClose, onError: setError });
  const pick = useAutoImportPick({ detected: session.detected, setDetected: session.setDetected, url: session.url, onImport, onError: setError });
  return { error, setError, session, pick };
}

function AutoImportDialog({
  onClose,
  onImport,
}: {
  onClose: () => void;
  onImport: (elements: ElementItem[]) => Promise<{ ok: boolean; error?: string }>;
}) {
  const { error, setError, session, pick } = useAutoDialogState(onClose, onImport);
  const { step, url, headless, detected, dedupStats, closeBrowser } = session;
  const { pageName, setPageName, imported, deselectedAll, selectedCount, saving } = pick;

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center" onClick={closeBrowser}>
      <div
        className="w-[720px] max-h-[85vh] bg-bg-card rounded-xl border border-border/60 shadow-2xl animate-slide-up flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <AutoDialogHeader onClose={closeBrowser} />
        {error && <AutoErrorBanner error={error} onDismiss={() => setError(null)} />}
        {step === "url" && (
          <AutoUrlStep url={url} setUrl={session.setUrl} headless={headless} setHeadless={session.setHeadless} onStart={session.startDetection} />
        )}
        {step === "opening" && <AutoOpeningStep headless={headless} url={url} />}
        {step === "ready" && (
          <AutoReadyStep onTriggerScan={session.triggerScan} onPoll={() => session.pollElements()} onCloseBrowser={closeBrowser} />
        )}
        {step === "results" && (
          <AutoResultsStep
            detected={detected}
            dedupStats={dedupStats}
            url={url}
            pageName={pageName}
            setPageName={setPageName}
            imported={imported}
            deselectedAll={deselectedAll}
            onToggleAll={pick.toggleAll}
            selectedCount={selectedCount}
            saving={saving}
            onToggleElement={pick.toggleElement}
            onRename={pick.updateName}
            onConfirm={pick.confirmImport}
            onRestart={session.restart}
            onCloseBrowser={closeBrowser}
          />
        )}
      </div>
    </div>
  );
}

/* ---------- Page Import Dialog ---------- */

/** 按页面导入弹窗：URL 入口，保存到 localStorage 后进入自动识别流程 */
function PageImportDialog({
  onClose,
  onStartAutoImport,
}: {
  onClose: () => void;
  onStartAutoImport: () => void;
}) {
  const [url, setUrl] = useState("");

  const handleStart = () => {
    const saved = savePageImportUrl(url);
    if (!saved) return;
    onStartAutoImport();
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center" onClick={onClose}>
      <div
        className="w-[480px] bg-bg-card rounded-xl border border-border/60 shadow-2xl animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        <PageImportHeader onClose={onClose} />

        <div className="p-6 space-y-4">
          <div>
            <label className="text-xs font-medium text-text-tertiary block mb-2">输入页面 URL</label>
            <input
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com/page"
              className="input"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter") handleStart();
              }}
            />
          </div>

          <PageImportHint />
        </div>

        <PageImportFooter url={url} onStart={handleStart} onClose={onClose} />
      </div>
    </div>
  );
}

/** 将页面导入 URL 去空格后写入 localStorage，返回空串时返回 null 表示无效 */
function savePageImportUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return null;
  localStorage.setItem("pageImportUrl", trimmed);
  return trimmed;
}

/** 按页面导入弹窗头部：标题 + 关闭按钮 */
function PageImportHeader({ onClose }: { onClose: () => void }) {
  return (
    <div className="flex items-center justify-between px-6 py-4 border-b border-border/60">
      <div className="flex items-center gap-2">
        <Monitor className="w-5 h-5 text-accent" />
        <h2 className="text-lg font-semibold">按页面导入元素</h2>
      </div>
      <button onClick={onClose} className="p-1 rounded hover:bg-bg-elevated">
        <X className="w-5 h-5" />
      </button>
    </div>
  );
}

/** 按页面导入功能说明提示块 */
function PageImportHint() {
  return (
    <div className="bg-bg-elevated/50 rounded-lg p-3 text-xs text-text-tertiary">
      <p className="font-medium text-text-secondary mb-1">📋 功能说明</p>
      输入页面 URL 后，系统将打开浏览器并自动识别该页面上的所有可交互元素（按钮、输入框、链接等），
      您可以选择需要的元素一键导入到元素库。
    </div>
  );
}

/** 按页面导入弹窗底部：取消/开始识别按钮 */
function PageImportFooter({ url, onStart, onClose }: {
  url: string;
  onStart: () => void;
  onClose: () => void;
}) {
  return (
    <div className="px-6 py-4 border-t border-border/60 flex items-center justify-end gap-2">
      <button onClick={onClose} className="btn-secondary">取消</button>
      <button
        onClick={onStart}
        disabled={!url.trim()}
        className="btn-primary disabled:opacity-50"
      >
        <Globe className="w-4 h-4" />
        开始识别
      </button>
    </div>
  );
}
