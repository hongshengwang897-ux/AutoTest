import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw, Search, Layers, Upload, Download, CheckCheck, FolderInput, Sparkles, Play } from "lucide-react";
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

/** 允许的状态流转（与后端 REVIEW_TRANSITIONS 一致） */
const REVIEW_TRANSITIONS: Record<string, string[]> = {
  pending_review: ["approved", "needs_optimization", "unavailable"],
  approved: ["needs_optimization", "unavailable"],
  needs_optimization: ["optimization_pending_review", "unavailable"],
  optimization_pending_review: ["approved", "needs_optimization"],
  unavailable: ["pending_review"],
};

/** 测试用例管理 — 5 级模块树 + 用例列表（7 种类型/审核流转/套件/Excel 导入导出/批量操作） */
export default function TestCaseCenter({ projectId }: { projectId: string }) {
  const [modules, setModules] = useState<TestcaseModule[]>([]);
  const [selectedModuleId, setSelectedModuleId] = useState("");
  const [cases, setCases] = useState<FunctionalTestcase[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // 筛选
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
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
    if (statusFilter) params.reviewStatus = statusFilter;
    if (levelFilter) params.level = levelFilter;
    const res = await autotestService.testcaseCenter.testcases.list(params);
    if (res.ok) setCases(res.data.items || []);
    else toast.error(res.error || "加载用例失败");
    setLoading(false);
    setSelectedIds(new Set());
  }, [projectId, selectedModuleId, search, typeFilter, statusFilter, levelFilter]);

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
    { key: "name", title: "用例名称", render: (r) => <span className="font-medium text-text">{r.name}</span> },
    { key: "module", title: "所属模块", render: (r) => <span className="text-text-tertiary">{modules.find((m) => m.id === r.moduleId)?.name || "—"}</span> },
    { key: "testType", title: "测试类型", align: "center", render: (r) => <Tag color="blue">{TEST_TYPES.find((t) => t.value === r.testType)?.label || r.testType}</Tag> },
    { key: "level", title: "等级", align: "center", render: (r) => <Tag color={r.level === "P0" ? "red" : r.level === "P1" ? "orange" : "gray"}>{r.level}</Tag> },
    {
      key: "reviewStatus", title: "审核状态", align: "center",
      render: (r) => <Tag color={STATUS_TAG_COLOR[r.reviewStatus] || "gray"}>{REVIEW_STATUS_LABELS[r.reviewStatus] || r.reviewStatus}</Tag>,
    },
    { key: "steps", title: "步骤数", align: "center", render: (r) => r.steps.length },
    {
      key: "review", title: "审核操作", align: "center", width: "w-44",
      render: (r) => {
        const next = REVIEW_TRANSITIONS[r.reviewStatus] || [];
        if (!next.length) return <span className="text-text-tertiary">—</span>;
        return (
          <div className="inline-flex gap-1">
            {next.map((s) => (
              <button key={s} onClick={() => void review(r, s)} title={`流转为「${REVIEW_STATUS_LABELS[s]}」`}
                className={`rounded border px-1.5 py-0.5 text-[11px] transition-colors ${STATUS_ACTION_CLASS[s] || "text-text-tertiary border-border/60"}`}>
                {REVIEW_STATUS_LABELS[s]}
              </button>
            ))}
          </div>
        );
      },
    },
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
              {/* 搜索与筛选：统一字号/高度，收窄宽度以保证单行显示 */}
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="relative shrink-0">
                  <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-tertiary pointer-events-none" />
                  <TextInput
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="搜索用例名称"
                    className="!py-1.5 pl-7 w-44"
                    aria-label="搜索用例名称"
                  />
                </div>
                <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="!py-1.5 w-24" aria-label="测试类型筛选">
                  <option value="">全部类型</option>
                  {TEST_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </Select>
                <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="!py-1.5 w-24" aria-label="审核状态筛选">
                  <option value="">全部状态</option>
                  {Object.entries(REVIEW_STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </Select>
                <Select value={levelFilter} onChange={(e) => setLevelFilter(e.target.value)} className="!py-1.5 w-20" aria-label="等级筛选">
                  <option value="">全部等级</option>
                  {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
                </Select>
              </div>

              {/* 操作按钮 */}
              <div className="flex flex-wrap items-center gap-1.5">
                <Button onClick={() => setAiOpen(true)} className="!py-1.5 !px-2.5" title="AI 根据需求描述智能生成测试用例">
                  <Sparkles className="w-3.5 h-3.5" /> AI 生成
                </Button>
                <Button variant="secondary" onClick={() => void loadCases()} className="!py-1.5 !px-2.5" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></Button>
                <Button variant="secondary" onClick={() => setSuiteOpen(true)} className="!py-1.5 !px-2.5"><Layers className="w-3.5 h-3.5" /> 套件管理</Button>
                <Button variant="secondary" onClick={() => { setImportFile(null); setImportResult(null); setImportOpen(true); }} className="!py-1.5 !px-2.5"><Upload className="w-3.5 h-3.5" /> 导入</Button>
                <Button variant="secondary" onClick={() => void exportExcel()} className="!py-1.5 !px-2.5"><Download className="w-3.5 h-3.5" /> 导出</Button>
                <Button variant="secondary" onClick={openCreate} className="!py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 新建用例</Button>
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
          rowActions={(row) => (
            <>
              <TextAction icon={<Play className="w-3.5 h-3.5" />} label="执行" onClick={() => setExecuteTarget(row)} />
              <TextAction icon={<Pencil className="w-3.5 h-3.5" />} label="编辑" onClick={() => openEdit(row)} />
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
    </div>
  );
}
