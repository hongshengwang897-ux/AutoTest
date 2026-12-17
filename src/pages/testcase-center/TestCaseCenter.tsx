import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Plus, Pencil, Trash2, RefreshCw, Search, Layers, Upload, Download, CheckCheck, FolderInput, Sparkles, Play, Copy, Eye, ListOrdered, ChevronDown, Check } from "lucide-react";
import ModuleTree from "@/components/ModuleTree";
import { autotestService } from "@/api/services";
import { confirmAction } from "@/components/ConfirmDialog";
import { toast } from "@/components/ui/Toast";
import Modal from "@/components/ui/Modal";
import DataTable, { Tag, TextAction, type Column } from "@/components/ui/DataTable";
import Popconfirm from "@/components/ui/Popconfirm";
import { Field, Select, Button, PageHeader, TextInput } from "@/components/ui/Form";
import type { FunctionalTestcase, TestcaseModule } from "@/types/autotest";
import TestcaseFormModal, { TEST_TYPES, REVIEW_STATUS_LABELS, LEVELS, type TestcaseFormState } from "./TestcaseFormModal";
import SuiteManageModal from "./SuiteManageModal";
import AiGenerateCaseModal from "./AiGenerateCaseModal";
import ExecuteTestCaseModal, { type ExecutionMode } from "./ExecuteTestCaseModal";

// FIX-STATUS-COLOR：审核状态五态配色对齐设计稿——待审核=橙、通过=绿、优化=蓝、优化待审核=青、不可用=粉
const STATUS_TAG_COLOR: Record<string, "blue" | "green" | "orange" | "gray" | "red" | "cyan" | "pink"> = {
  pending_review: "orange", approved: "green", needs_optimization: "blue",
  optimization_pending_review: "cyan", unavailable: "pink",
};

/** 审核操作按钮按目标状态着色（与 Tag 色系一致，带边框如同设计稿的选中态） */
const STATUS_ACTION_CLASS: Record<string, string> = {
  pending_review: "text-warning border-warning/40 bg-warning/5 hover:bg-warning/15",
  approved: "text-success border-success/40 bg-success/5 hover:bg-success/15",
  needs_optimization: "text-accent border-accent/40 bg-accent/5 hover:bg-accent/15",
  optimization_pending_review: "text-cyan-600 border-cyan-500/40 bg-cyan-500/5 hover:bg-cyan-500/15 dark:text-cyan-400",
  unavailable: "text-pink-600 border-pink-500/40 bg-pink-500/5 hover:bg-pink-500/15 dark:text-pink-400",
};

/** 审核状态下拉：状态徽标即触发器，点击展开全部状态（与筛选数量一致），任意状态可直接切换 */
function StatusDropdown({ status, onChange }: { status: string; onChange: (next: string) => void }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  // 与筛选面板同源：展示全部五种状态，数量一致；不设流转限制，仅标记当前态
  const allStatuses = Object.keys(REVIEW_STATUS_LABELS);

  useEffect(() => {
    if (!open) return;
    const update = () => {
      const el = triggerRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const menuH = 8 + allStatuses.length * 28 + 4;
      const openDown = r.bottom + 6 + menuH <= window.innerHeight;
      const top = openDown ? r.bottom + 6 : Math.max(6, r.top - menuH - 6);
      setPos({ top, left: Math.min(Math.max(6, r.left), window.innerWidth - 160) });
    };
    update();
    const onDocDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || menuRef.current?.contains(t)) return;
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
  }, [open, allStatuses.length]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        title="点击更改审核状态"
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
        className="inline-flex items-center gap-0.5 rounded focus:outline-none"
      >
        <Tag color={STATUS_TAG_COLOR[status] || "gray"}>{REVIEW_STATUS_LABELS[status] || status}</Tag>
        <ChevronDown className={`w-3 h-3 text-text-tertiary transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && pos && createPortal(
        <div
          ref={menuRef}
          style={{ top: pos.top, left: pos.left }}
          className="fixed z-[95] w-40 rounded-lg border border-border bg-bg-card p-1 shadow-xl animate-slide-up"
          role="listbox"
        >
          {allStatuses.map((s) => {
            const isCurrent = s === status;
            return (
              <button
                key={s}
                type="button"
                role="option"
                aria-selected={isCurrent}
                title={isCurrent ? "当前状态" : `切换为「${REVIEW_STATUS_LABELS[s]}」`}
                onClick={(e) => { e.stopPropagation(); setOpen(false); onChange(s); }}
                className={`flex w-full items-center justify-between gap-1 rounded border px-2 py-1.5 text-left text-[11px] transition-colors ${STATUS_ACTION_CLASS[s] || "border-border/60 text-text-secondary"} hover:brightness-110`}
              >
                <span>{REVIEW_STATUS_LABELS[s]}</span>
                {isCurrent && <Check className="w-3 h-3 shrink-0" />}
              </button>
            );
          })}
        </div>,
        document.body
      )}
    </>
  );
}

/** 测试用例管理 — 5 级模块树 + 用例列表（7 种类型/审核流转/套件/Excel 导入导出/批量操作） */
export default function TestCaseCenter({ projectId }: { projectId: string }) {
  const [modules, setModules] = useState<TestcaseModule[]>([]);
  const [selectedModuleId, setSelectedModuleId] = useState("");
  const [cases, setCases] = useState<FunctionalTestcase[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  // FIX-TC-REWORK：审核状态多选筛选（chips）+ UI 用例名映射 + 查看/执行队列
  const [statusFilters, setStatusFilters] = useState<Set<string>>(new Set());
  const [statusFilterPanel, setStatusFilterPanel] = useState(false);
  const [uiCaseNames, setUiCaseNames] = useState<Record<string, string>>({});
  const [uiCases, setUiCases] = useState<Array<{ id: string; name: string; level?: string }>>([]);
  const [viewTarget, setViewTarget] = useState<FunctionalTestcase | null>(null);
  const [queueOpen, setQueueOpen] = useState(false);
  const [queueRunning, setQueueRunning] = useState(false);
  const [queueProgress, setQueueProgress] = useState<Array<{ name: string; status: string }>>([]);

  // 筛选
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [levelFilter, setLevelFilter] = useState("");

  // 表单弹窗
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<FunctionalTestcase | null>(null);
  const [saving, setSaving] = useState(false);

  // 套件 / 导入 / 批量移动 弹窗
  const [suiteOpen, setSuiteOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{ imported: number; total: number; errors: string[] } | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveTarget, setMoveTarget] = useState("");
  // AI 生成用例弹窗
  const [aiOpen, setAiOpen] = useState(false);
  // 执行测试用例弹窗（三种执行模式）
  const [executeTarget, setExecuteTarget] = useState<FunctionalTestcase | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadModules = useCallback(async () => {
    const res = await autotestService.testcaseCenter.modules.list(projectId);
    if (res.ok) setModules(res.data.items || []);
  }, [projectId]);

  const loadCases = useCallback(async () => {
    setLoading(true);
    const params: Record<string, string> = { projectId };
    if (selectedModuleId) params.moduleId = selectedModuleId;
    if (search.trim()) params.search = search.trim();
    if (typeFilter) params.testType = typeFilter;
    // FIX-TC-REWORK：审核状态多选（chips）→ 逗号分隔传后端
    if (statusFilters.size) params.reviewStatus = [...statusFilters].join(",");
    if (levelFilter) params.level = levelFilter;
    const res = await autotestService.testcaseCenter.testcases.list(params);
    if (res.ok) {
      // 按 displayNo 倒序（数字 ID 语义，最新创建最大）
      const items = (res.data.items || []).slice().sort((a: any, b: any) => (b.displayNo || 0) - (a.displayNo || 0));
      setCases(items);
    } else toast.error(res.error || "加载用例失败");
    setLoading(false);
    setSelectedIds(new Set());
  }, [projectId, selectedModuleId, search, typeFilter, statusFilters, levelFilter]);

  /** FIX-TC-REWORK：UI 用例名映射（UI自动化列显示 ✓-UI 用例名） */
  useEffect(() => {
    void (async () => {
      const res = await autotestService.uiTestcases.list({ projectId });
      if (res.ok) {
        const map: Record<string, string> = {};
        const list: Array<{ id: string; name: string; level?: string }> = [];
        for (const u of res.data?.items || []) {
          map[u.id] = u.name;
          list.push({ id: u.id, name: u.name, level: (u as any).level });
        }
        setUiCaseNames(map);
        setUiCases(list);
      }
    })();
  }, [projectId]);

  useEffect(() => { void loadModules(); }, [loadModules]);
  useEffect(() => { void loadCases(); }, [loadCases]);

  // ── 模块树操作 ──
  const createModule = async (parentId: string) => {
    const name = await import("@/components/PromptDialog").then((m) => m.promptAction({ title: "新建模块", label: "模块名称", placeholder: "输入模块名称" }));
    if (!name?.trim()) return;
    const res = await autotestService.testcaseCenter.modules.create({ projectId, name: name.trim(), parentId });
    if (!res.ok) { toast.error(res.error || "创建模块失败"); return; }
    void loadModules();
  };

  const renameModule = async (id: string, name: string) => {
    const res = await autotestService.testcaseCenter.modules.update(id, { projectId, name });
    if (!res.ok) { toast.error(res.error || "重命名失败"); return; }
    void loadModules();
  };

  const deleteModule = async (id: string) => {
    const res = await autotestService.testcaseCenter.modules.remove(id, projectId);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("模块已删除");
    if (selectedModuleId === id) setSelectedModuleId("");
    void loadModules();
  };

  // ── 用例操作 ──
  const openCreate = () => { setEditing(null); setFormOpen(true); };
  const openEdit = (row: FunctionalTestcase) => { setEditing(row); setFormOpen(true); };

  const saveCase = async (form: TestcaseFormState) => {
    setSaving(true);
    try {
      const payload = { projectId, ...form };
      const res = editing ? await autotestService.testcaseCenter.testcases.update(editing.id, payload, projectId) : await autotestService.testcaseCenter.testcases.create(payload);
      if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      toast.success(editing ? "用例已更新" : "用例已创建");
      setFormOpen(false);
      void loadCases();
    } finally { setSaving(false); }
  };

  const deleteCase = async (row: FunctionalTestcase) => {
    if (!await confirmAction({ title: "删除用例？", message: `将永久删除「${row.name}」及其步骤。`, confirmLabel: "确认删除" })) return;
    const res = await autotestService.testcaseCenter.testcases.remove(row.id, projectId);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("用例已删除");
    void loadCases();
  };

  const review = async (row: FunctionalTestcase, status: string) => {
    const res = await autotestService.testcaseCenter.review(row.id, status as any, projectId);
    if (!res.ok) { toast.error(res.error || "状态流转失败"); return; }
    toast.success(`已流转为「${REVIEW_STATUS_LABELS[status]}」`);
    void loadCases();
  };

  /** FIX-TC-REWORK：复制用例（对齐上游 CE 操作列） */
  const duplicateCase = async (row: FunctionalTestcase) => {
    const res = await autotestService.testcaseCenter.testcases.duplicate(row.id, projectId);
    if (!res.ok) { toast.error(res.error || "复制失败"); return; }
    toast.success(`已复制为「${res.data.name}」`);
    void loadCases();
  };

  /** FIX-TC-REWORK：审核状态筛选 chips 单选增删 */
  const toggleStatusFilter = (v: string) => {
    setStatusFilters((cur) => {
      const next = new Set(cur);
      if (next.has(v)) next.delete(v);
      else next.add(v);
      return next;
    });
  };

  /** FIX-TC-REWORK：执行队列——选中用例逐条发起执行（已绑 UI 用例走 hybrid，否则 ai_only），完成后展示逐条结果 */
  const runQueue = async () => {
    const targets = cases.filter((c) => selectedIds.has(c.id));
    if (!targets.length) { toast.warning("请先勾选要执行的用例"); return; }
    setQueueOpen(true);
    setQueueRunning(true);
    setQueueProgress(targets.map((t) => ({ name: t.name, status: "排队中" })));
    const done: Array<{ name: string; status: string }> = [];
    for (const t of targets) {
      const mode = String(t.uiTestcaseId || "") ? "hybrid" : "ai_only";
      try {
        const res = await autotestService.testcaseCenter.execute(t.id, {
          projectId, executionMode: mode as "hybrid" | "ai_only", uiTestCaseId: t.uiTestcaseId || undefined,
        }, { timeout: 120000 });
        done.push({ name: t.name, status: res.ok ? "已发起" : `发起失败：${res.error || ""}`.slice(0, 40) });
      } catch (err: unknown) {
        done.push({ name: t.name, status: err instanceof Error ? err.message.slice(0, 40) : "发起失败" });
      }
      setQueueProgress([...done, ...targets.slice(done.length).map((t) => ({ name: t.name, status: "排队中" }))]);
    }
    setQueueRunning(false);
    void loadCases();
  };

  // ── 批量操作 ──
  const toggleSelect = (id: string) => {
    setSelectedIds((cur) => { const next = new Set(cur); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  };
  const toggleAll = () => {
    setSelectedIds((cur) => (cur.size === cases.length ? new Set() : new Set(cases.map((c) => c.id))));
  };

  const batchDelete = async () => {
    if (!selectedIds.size) return;
    if (!await confirmAction({ title: "批量删除用例？", message: `将永久删除选中的 ${selectedIds.size} 条用例及其步骤。`, confirmLabel: "确认删除" })) return;
    const res = await autotestService.testcaseCenter.batchDelete([...selectedIds], projectId);
    if (!res.ok) { toast.error(res.error || "批量删除失败"); return; }
    toast.success(`已删除 ${res.data.deleted} 条用例`);
    void loadCases();
  };

  const batchUpdate = async (data: { level?: string; testType?: string; reviewStatus?: string }) => {
    if (!selectedIds.size) return;
    const res = await autotestService.testcaseCenter.batchUpdate([...selectedIds], data, projectId);
    if (!res.ok) { toast.error(res.error || "批量编辑失败"); return; }
    toast.success(`已更新 ${res.data.updated} 条用例`);
    void loadCases();
  };

  const batchMove = async () => {
    if (!selectedIds.size || !moveOpen) return;
    const res = await autotestService.testcaseCenter.batchMove([...selectedIds], moveTarget, projectId);
    if (!res.ok) { toast.error(res.error || "批量移动失败"); return; }
    toast.success(`已移动 ${res.data.moved} 条用例`);
    setMoveOpen(false);
    void loadCases();
  };

  // ── 导入 / 导出 ──
  const exportExcel = async (ids?: string[]) => {
    const res = await autotestService.testcaseCenter.exportExcel(projectId, ids);
    if (!res.ok || !res.blob) { toast.error(res.error || "导出失败"); return; }
    const url = URL.createObjectURL(res.blob);
    const a = document.createElement("a");
    a.href = url; a.download = res.filename; a.click();
    URL.revokeObjectURL(url);
    toast.success("已导出 Excel");
  };

  const doImport = async () => {
    if (!importFile) { toast.error("请选择 Excel 文件"); return; }
    setImporting(true);
    setImportResult(null);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
        reader.onerror = () => reject(new Error("读取文件失败"));
        reader.readAsDataURL(importFile);
      });
      const res = await autotestService.testcaseCenter.importExcel(projectId, base64);
      if (!res.ok) { toast.error(res.error || "导入失败"); return; }
      setImportResult({ imported: res.data.imported, total: res.data.total, errors: res.data.errors });
      toast.success(`导入完成：成功 ${res.data.imported}/${res.data.total} 条`);
      void loadCases();
      void loadModules();
    } finally { setImporting(false); }
  };

  const columns: Column<FunctionalTestcase>[] = [
    {
      key: "select", title: "", width: "w-10",
      render: (r) => (
        <input type="checkbox" className="w-3.5 h-3.5 accent-accent" checked={selectedIds.has(r.id)} onClick={(e) => e.stopPropagation()} onChange={() => toggleSelect(r.id)} />
      ),
    },
    { key: "displayNo", title: "ID", align: "center", width: "w-16",
      render: (r) => <span className="font-mono text-xs text-text-secondary">{r.displayNo || "—"}</span> },
    { key: "name", title: "用例名称",
      render: (r) => (
        <button type="button" className="block max-w-[220px] truncate text-left font-medium text-accent hover:underline" title={r.name}
          onClick={(e) => { e.stopPropagation(); setViewTarget(r); }}>
          {r.name}
        </button>
      ) },
    { key: "precondition", title: "前置条件",
      render: (r) => <span className="block max-w-[130px] truncate text-text-tertiary" title={r.precondition || ""}>{r.precondition || "—"}</span> },
    { key: "module", title: "所属模块", render: (r) => <span className="text-text-tertiary">{modules.find((m) => m.id === r.moduleId)?.name || "—"}</span> },
    { key: "level", title: "优先级", align: "center", render: (r) => <Tag color={r.level === "P0" ? "red" : r.level === "P1" ? "orange" : "gray"}>{r.level}</Tag> },
    { key: "testType", title: "测试类型", align: "center", render: (r) => <Tag color="blue">{TEST_TYPES.find((t) => t.value === r.testType)?.label || r.testType}</Tag> },
    {
      key: "reviewStatus", title: "审核状态", align: "center",
      // 审核操作已合并至此：点击状态徽标展开下拉，直接流转
      render: (r) => <StatusDropdown status={r.reviewStatus} onChange={(s) => void review(r, s)} />,
    },
    { key: "uiBinding", title: "UI自动化", align: "center",
      render: (r) => String(r.uiTestcaseId || "")
        ? <span className="inline-flex items-center gap-1 rounded bg-success/10 px-1.5 py-0.5 text-[10px] text-success" title={uiCaseNames[r.uiTestcaseId] || r.uiTestcaseId}>✓ {(uiCaseNames[r.uiTestcaseId] || "已绑定").slice(0, 12)}</span>
        : <span className="text-xs text-text-tertiary">未绑定</span> },
    { key: "creator", title: "创建者", align: "center", render: (r) => <span className="text-xs text-text-secondary">{r.creator || "admin"}</span> },
    { key: "createdAt", title: "创建时间", align: "center",
      render: (r) => <span className="text-xs text-text-tertiary">{r.createdAt ? r.createdAt.slice(5, 16).replace("T", " ") : "—"}</span> },
    { key: "steps", title: "步骤数", align: "center", render: (r) => r.steps.length },
  ];

  const allSelected = cases.length > 0 && selectedIds.size === cases.length;

  return (
    <div className="h-full flex gap-3">
      <aside className="w-56 shrink-0 rounded-lg border border-border/60 bg-bg-card p-2">
        <ModuleTree
          nodes={modules}
          selectedId={selectedModuleId}
          onSelect={setSelectedModuleId}
          onCreate={(parentId) => void createModule(parentId)}
          onRename={(id, name) => void renameModule(id, name)}
          onDelete={(id) => void deleteModule(id)}
          title="用例模块"
        />
        <button onClick={() => setSelectedModuleId("")} className="mt-2 w-full text-center text-[11px] text-text-tertiary hover:text-accent">显示全部用例</button>
      </aside>

      <section className="flex-1 min-w-0 flex flex-col">
        <PageHeader
          title="测试用例"
          count={cases.length}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {/* FIX-TC-REWORK：审核状态筛选改 chips 多选（对齐上游 CE：「待审核 ×」徽标，多选折叠 +N） */}
              <div className="relative shrink-0">
                <button type="button"
                  className="flex items-center gap-1.5 rounded-md border border-border/60 bg-bg-elevated/60 px-2.5 py-1.5 text-xs text-text-secondary hover:text-text"
                  onClick={() => setStatusFilterPanel((v) => !v)}
                  aria-label="审核状态筛选">
                  {statusFilters.size === 0
                    ? "审核状态"
                    : (
                      <span className="flex items-center gap-1">
                        {[...statusFilters].slice(0, 1).map((s) => (
                          <span key={s} className={`rounded px-1 py-0.5 text-[11px] ${STATUS_ACTION_CLASS[s] || "border border-border/60"}`}>
                            {REVIEW_STATUS_LABELS[s]}
                            <button type="button" className="ml-0.5 text-current/70 hover:text-danger"
                              onClick={(e) => { e.stopPropagation(); toggleStatusFilter(s); }}>×</button>
                          </span>
                        ))}
                        {statusFilters.size > 1 && <span className="text-text-tertiary">+{statusFilters.size - 1}</span>}
                      </span>
                    )}
                  <span className="text-text-tertiary">▾</span>
                </button>
                {statusFilterPanel && (
                  <div className="absolute left-0 top-full z-20 mt-1 w-44 rounded-lg border border-border/60 bg-bg-card p-1.5 shadow-lg">
                    {Object.entries(REVIEW_STATUS_LABELS).map(([v, l]) => (
                      <label key={v} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs hover:bg-bg-elevated/60">
                        <input type="checkbox" className="accent-accent" checked={statusFilters.has(v)} onChange={() => toggleStatusFilter(v)} />
                        <span className={`rounded border px-1 py-0.5 text-[11px] ${STATUS_ACTION_CLASS[v] || "border-border/60"}`}>{l}</span>
                      </label>
                    ))}
                    <button type="button" className="mt-1 w-full rounded px-2 py-1 text-left text-xs text-text-tertiary hover:bg-bg-elevated/60"
                      onClick={() => { setStatusFilters(new Set()); setStatusFilterPanel(false); }}>
                      清除筛选
                    </button>
                  </div>
                )}
              </div>
              <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="!py-1.5 w-28" aria-label="筛选测试类型">
                <option value="">筛选测试类型</option>
                {TEST_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </Select>
              <Select value={levelFilter} onChange={(e) => setLevelFilter(e.target.value)} className="!py-1.5 w-24" aria-label="筛选优先级">
                <option value="">筛选优先级</option>
                {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
              </Select>

              {/* 导出 / 导入（与上游 CE 一致置于筛选区旁） */}
              <div className="flex flex-wrap items-center gap-1.5">
                <Button variant="secondary" onClick={() => void exportExcel()} className="!py-1.5 !px-2.5"><Download className="w-3.5 h-3.5" /> 导出</Button>
                <Button variant="secondary" onClick={() => { setImportFile(null); setImportResult(null); setImportOpen(true); }} className="!py-1.5 !px-2.5"><Upload className="w-3.5 h-3.5" /> 导入</Button>
              </div>

              {/* 右侧主操作：执行队列 / 生成用例 / 添加用例 */}
              <div className="flex flex-wrap items-center gap-1.5">
                <Button variant="secondary" onClick={() => setQueueOpen(true)} className="!py-1.5 !px-2.5" title="把勾选的用例加入执行队列，逐条发起执行">
                  <ListOrdered className="w-3.5 h-3.5" /> 执行队列
                </Button>
                <Button onClick={() => setAiOpen(true)} className="!py-1.5 !px-2.5" title="AI 根据需求描述智能生成测试用例">
                  <Sparkles className="w-3.5 h-3.5" /> 生成用例
                </Button>
                <Button variant="secondary" onClick={openCreate} className="!py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 添加用例</Button>
                <Button variant="secondary" onClick={() => setSuiteOpen(true)} className="!py-1.5 !px-2.5"><Layers className="w-3.5 h-3.5" /> 套件管理</Button>
                <Button variant="secondary" onClick={() => void loadCases()} className="!py-1.5 !px-2.5" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></Button>
              </div>
            </div>
          }
        />

        {/* 批量操作栏 */}
        {selectedIds.size > 0 && (
          <div className="mb-2 flex items-center gap-2 rounded-lg border border-accent/30 bg-accent/5 px-3 py-2 text-xs shrink-0">
            <CheckCheck className="w-3.5 h-3.5 text-accent" />
            <span className="text-accent">已选 {selectedIds.size} 条</span>
            <Button variant="secondary" className="!py-1 !px-2 text-[11px]" onClick={() => batchUpdate({ level: "P1" })}>批量改等级 P1</Button>
            <Button variant="secondary" className="!py-1 !px-2 text-[11px]" onClick={() => batchUpdate({ reviewStatus: "approved" })}>批量审核通过</Button>
            <Button variant="secondary" className="!py-1 !px-2 text-[11px]" onClick={() => { setMoveTarget(""); setMoveOpen(true); }}><FolderInput className="w-3 h-3" /> 批量移动</Button>
            <Button variant="secondary" className="!py-1 !px-2 text-[11px]" onClick={() => void exportExcel([...selectedIds])}><Download className="w-3 h-3" /> 导出选中</Button>
            <Popconfirm title={`删除选中的 ${selectedIds.size} 条用例？`} okText="删除" onConfirm={() => void batchDelete()}>
              <Button variant="danger" className="!py-1 !px-2 text-[11px]"><Trash2 className="w-3 h-3" /> 批量删除</Button>
            </Popconfirm>
            <button className="ml-auto text-text-tertiary hover:text-text" onClick={() => setSelectedIds(new Set())}>取消选择</button>
          </div>
        )}

        <DataTable
          columns={columns}
          rows={cases}
          loading={loading}
          emptyText="暂无用例"
          emptyHint="点击「新建用例」或「导入」开始"
          pagination
          onRowClick={openEdit}
          rowActionsWidth="w-56"
          rowActions={(row) => (
            <>
              <TextAction icon={<Eye className="w-3.5 h-3.5" />} label="查看" onClick={() => setViewTarget(row)} />
              <TextAction icon={<Pencil className="w-3.5 h-3.5" />} label="编辑" onClick={() => openEdit(row)} />
              <TextAction icon={<Play className="w-3.5 h-3.5" />} label="执行" onClick={() => setExecuteTarget(row)} />
              <TextAction icon={<Copy className="w-3.5 h-3.5" />} label="复制" onClick={() => void duplicateCase(row)} />
              <Popconfirm title="删除该用例？" okText="删除" onConfirm={() => void deleteCase(row)}>
                <TextAction icon={<Trash2 className="w-3.5 h-3.5" />} label="删除" danger onClick={() => {}} />
              </Popconfirm>
            </>
          )}
        />
      </section>

      <TestcaseFormModal
        open={formOpen}
        editing={editing}
        modules={modules}
        defaultModuleId={selectedModuleId}
        saving={saving}
        uiCases={uiCases}
        onClose={() => setFormOpen(false)}
        onSave={(form) => void saveCase(form)}
      />

      <AiGenerateCaseModal
        open={aiOpen}
        projectId={projectId}
        modules={modules}
        defaultModuleId={selectedModuleId}
        onClose={() => setAiOpen(false)}
        onSaved={() => { void loadCases(); void loadModules(); }}
      />

      <SuiteManageModal open={suiteOpen} projectId={projectId} cases={cases} onClose={() => setSuiteOpen(false)} />

      <ExecuteTestCaseModal
        open={!!executeTarget}
        testcase={executeTarget}
        projectId={projectId}
        onClose={() => setExecuteTarget(null)}
        onSubmitted={(_executionId: string, _mode: ExecutionMode) => { void loadCases(); }}
      />

      {/* 批量移动弹窗 */}
      <Modal open={moveOpen} title={`批量移动 ${selectedIds.size} 条用例`} onClose={() => setMoveOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setMoveOpen(false)}>取消</Button>
            <Button onClick={() => void batchMove()} disabled={!moveTarget && moveTarget !== ""}>移动</Button>
          </>
        }
      >
        <Field label="目标模块" hint="选择「根目录」可移出所有模块">
          <Select value={moveTarget} onChange={(e) => setMoveTarget(e.target.value)}>
            <option value="">根目录</option>
            {modules.map((m) => <option key={m.id} value={m.id}>{"　".repeat(Math.max(0, m.level - 1))}{m.name}</option>)}
          </Select>
        </Field>
      </Modal>

      {/* 导入弹窗 */}
      <Modal open={importOpen} title="导入用例（Excel）" onClose={() => setImportOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setImportOpen(false)}>关闭</Button>
            <Button onClick={() => void doImport()} loading={importing} disabled={!importFile || importing}><Upload className="w-3.5 h-3.5" /> 导入</Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="rounded-lg border border-border/60 bg-bg-elevated/40 p-3 text-[11px] leading-5 text-text-tertiary">
            <div className="mb-1 flex items-center gap-1 font-medium text-text-secondary"><Sparkles className="w-3.5 h-3.5 text-accent" />模板字段（可先「导出」一份按格式填写）</div>
            用例名称（必填）、所属模块（不存在时自动创建）、测试类型、用例等级、审核状态、前置描述、测试步骤（每行一步）、预期结果（每行对应一步）、备注
          </div>
          <Field label="选择 Excel 文件">
            <input
              ref={fileInputRef} type="file" accept=".xlsx,.xls"
              onChange={(e) => setImportFile(e.target.files?.[0] || null)}
              className="input w-full !py-1.5 text-xs"
            />
          </Field>
          {importResult && (
            <div className={`rounded-lg border p-3 text-xs ${importResult.imported === importResult.total ? "border-success/30 bg-success/10 text-success" : "border-warning/30 bg-warning/10 text-warning"}`}>
              导入完成：成功 {importResult.imported}/{importResult.total} 条
              {importResult.errors.length > 0 && (
                <div className="mt-1.5 space-y-0.5 text-[11px]">
                  {importResult.errors.slice(0, 5).map((e, i) => <div key={i}>{e}</div>)}
                  {importResult.errors.length > 5 && <div>…共 {importResult.errors.length} 条提示</div>}
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* FIX-TC-REWORK：用例查看弹窗（只读） */}
      <Modal open={!!viewTarget} title={`用例详情：${viewTarget?.name || ""}`} onClose={() => setViewTarget(null)} width="max-w-2xl">
        {viewTarget && (
          <div className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
              <div><span className="text-text-tertiary">所属模块：</span>{modules.find((m) => m.id === viewTarget.moduleId)?.name || "—"}</div>
              <div><span className="text-text-tertiary">测试类型：</span>{TEST_TYPES.find((t) => t.value === viewTarget.testType)?.label || viewTarget.testType}</div>
              <div><span className="text-text-tertiary">优先级：</span>{viewTarget.level}</div>
              <div><span className="text-text-tertiary">审核状态：</span>{REVIEW_STATUS_LABELS[viewTarget.reviewStatus] || viewTarget.reviewStatus}</div>
              <div><span className="text-text-tertiary">UI自动化：</span>{viewTarget.uiTestcaseId ? (uiCaseNames[viewTarget.uiTestcaseId] || "已绑定") : "未绑定"}</div>
              <div><span className="text-text-tertiary">创建者：</span>{viewTarget.creator || "admin"}</div>
            </div>
            <div><span className="text-text-tertiary">前置条件：</span>{viewTarget.precondition || "—"}</div>
            <div className="space-y-1">
              <div className="text-text-tertiary">测试步骤：</div>
              {viewTarget.steps.length === 0 ? <div className="pl-4 text-xs text-text-tertiary">（无步骤）</div> : viewTarget.steps.map((s, i) => (
                <div key={s.id || i} className="rounded border border-border/40 px-2 py-1 text-xs">
                  <span className="mr-1.5 text-text-tertiary">{i + 1}.</span>{s.description}
                  {s.expectedResult ? <span className="ml-2 text-text-tertiary">→ 预期：{s.expectedResult}</span> : null}
                </div>
              ))}
            </div>
            {viewTarget.notes ? <div><span className="text-text-tertiary">备注：</span>{viewTarget.notes}</div> : null}
          </div>
        )}
      </Modal>

      {/* FIX-TC-REWORK：执行队列弹窗（逐条发起执行 + 进度） */}
      <Modal open={queueOpen} title="执行队列" onClose={() => { if (!queueRunning) setQueueOpen(false); }} width="max-w-lg">
        <div className="space-y-2">
          {queueProgress.length === 0 ? (
            <div className="text-sm text-text-tertiary">勾选用例后点击「执行队列」逐条发起执行；已绑定 UI 用例走智能双模，未绑定走 AI 探索模式。</div>
          ) : (
            queueProgress.map((p, i) => (
              <div key={i} className="flex items-center justify-between rounded border border-border/40 px-2.5 py-1.5 text-xs">
                <span className="truncate text-text">{p.name}</span>
                <span className={p.status === "已发起" ? "text-success" : p.status === "排队中" ? "text-text-tertiary" : "text-danger"}>{p.status}</span>
              </div>
            ))
          )}
          {queueRunning && <div className="text-xs text-accent">执行发起中…</div>}
        </div>
      </Modal>
    </div>
  );
}
