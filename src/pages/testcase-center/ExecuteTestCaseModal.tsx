/**
 * 执行测试用例弹窗 — 对齐 WHartTest ExecuteTestCaseModal
 *
 * 用例信息（名称/等级）+ UI 自动化绑定（已绑定 / 关联已有 UI 用例）
 * + 三种执行模式（智能双模 / 仅脚本 / 纯 AI 探索）
 * + 纯 AI 模式下的「执行完成后自动生成并绑定 UI 自动化用例」选项。
 */
import { useEffect, useState } from "react";
import { CheckCircle2, Play } from "lucide-react";
import Modal from "@/components/ui/Modal";
import { Button, Select } from "@/components/ui/Form";
import { Tag } from "@/components/ui/DataTable";
import { toast } from "@/components/ui/Toast";
import { autotestService } from "@/api/services";
import type { FunctionalTestcase, UiTestcase } from "@/types/autotest";

export type ExecutionMode = "hybrid" | "script_only" | "ai_only";

const LEVEL_COLORS: Record<string, "red" | "orange" | "gray" | "blue"> = {
  P0: "red", P1: "orange", P2: "blue", P3: "gray",
};

const MODE_OPTIONS: Array<{ value: ExecutionMode; title: string; desc: string }> = [
  {
    value: "hybrid", title: "智能双模执行（推荐）",
    desc: "先高速运行 UI 自动化脚本（零 Token、秒级执行）；若执行失败，AI 测试工程师自动介入诊断并自愈！",
  },
  {
    value: "script_only", title: "仅执行 UI 自动化脚本",
    desc: "仅运行绑定的 Playwright/Actuator UI 脚本，失败不调用 AI 介入。",
  },
  {
    value: "ai_only", title: "纯 AI 探索执行",
    desc: "由大模型 Agent 全程操作浏览器探索执行测试步骤。",
  },
];

interface ExecuteTestCaseModalProps {
  open: boolean;
  testcase: FunctionalTestcase | null;
  projectId: string;
  onClose: () => void;
  /** 执行已提交（后台运行），参数为 executionId 与模式 */
  onSubmitted?: (executionId: string, mode: ExecutionMode) => void;
}

export default function ExecuteTestCaseModal({ open, testcase, projectId, onClose, onSubmitted }: ExecuteTestCaseModalProps) {
  const [mode, setMode] = useState<ExecutionMode>("hybrid");
  const [generateAsset, setGenerateAsset] = useState(false);
  const [showBindSelect, setShowBindSelect] = useState(false);
  const [selectedUiId, setSelectedUiId] = useState("");
  const [uiTestcases, setUiTestcases] = useState<UiTestcase[]>([]);
  const [loadingUi, setLoadingUi] = useState(false);
  const [executing, setExecuting] = useState(false);

  // 打开时重置表单 + 加载项目 UI 用例列表（对齐 Vue 版 watch(visible)）
  useEffect(() => {
    if (!open || !testcase) return;
    const hasBound = !!testcase.uiTestcaseId;
    setMode(hasBound ? ((testcase.executionMode || "hybrid") as ExecutionMode) : "ai_only");
    setGenerateAsset(!hasBound);
    setSelectedUiId(testcase.uiTestcaseId || "");
    setShowBindSelect(false);
    setLoadingUi(true);
    autotestService.uiTestcases.list({ projectId })
      .then((res) => { if (res.ok) setUiTestcases(res.data.items || []); })
      .finally(() => setLoadingUi(false));
  }, [open, testcase, projectId]);

  const boundUiCase = testcase?.uiTestcaseId
    ? uiTestcases.find((c) => c.id === testcase.uiTestcaseId)
    : selectedUiId ? uiTestcases.find((c) => c.id === selectedUiId) : undefined;
  const hasAvailableUiCase = !!testcase?.uiTestcaseId || !!selectedUiId;

  // 选择/取消选择 UI 用例时的模式联动（对齐 Vue 版 watch(selectedUiTestCaseId)）
  const pickUiCase = (id: string) => {
    setSelectedUiId(id);
    if (id && mode === "ai_only") setMode("hybrid");
    else if (!id && !testcase?.uiTestcaseId && mode !== "ai_only") setMode("ai_only");
  };

  const confirm = async () => {
    if (!testcase) return;
    setExecuting(true);
    try {
      const res = await autotestService.testcaseCenter.execute(testcase.id, {
        projectId,
        executionMode: mode,
        uiTestCaseId: selectedUiId || testcase.uiTestcaseId || undefined,
        generatePlaywrightScript: generateAsset,
      });
      if (!res.ok) { toast.error(res.error || "执行提交失败"); return; }
      toast.success(`已提交${mode === "hybrid" ? "智能双模" : mode === "script_only" ? "脚本" : "AI 探索"}执行（executionId=${res.data.executionId}），可在「UI 自动化 → 执行记录」查看结果`);
      onSubmitted?.(res.data.executionId, mode);
      onClose();
    } finally {
      setExecuting(false);
    }
  };

  return (
    <Modal
      open={open} title="执行测试用例" onClose={onClose} width="max-w-lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>取消</Button>
          <Button onClick={() => void confirm()} loading={executing}><Play className="w-3.5 h-3.5" /> 开始执行</Button>
        </>
      }
    >
      <div className="space-y-3">
        {/* 用例信息 */}
        <div className="rounded-lg border border-border/60 overflow-hidden text-xs">
          <div className="grid grid-cols-[6rem_1fr] border-b border-border/40">
            <div className="px-3 py-2 bg-bg-elevated/40 text-text-tertiary">用例名称</div>
            <div className="px-3 py-2 text-text">{testcase?.name || "-"}</div>
          </div>
          <div className="grid grid-cols-[6rem_1fr] border-b border-border/40">
            <div className="px-3 py-2 bg-bg-elevated/40 text-text-tertiary">用例等级</div>
            <div className="px-3 py-2"><Tag color={LEVEL_COLORS[testcase?.level || "P2"] || "gray"}>{testcase?.level || "-"}</Tag></div>
          </div>
          <div className="grid grid-cols-[6rem_1fr]">
            <div className="px-3 py-2 bg-bg-elevated/40 text-text-tertiary">UI 自动化绑定</div>
            <div className="px-3 py-2">
              {boundUiCase ? (
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-success" />
                  <span className="font-medium text-text">{boundUiCase.name}</span>
                  <Tag color="blue">{boundUiCase.level || "P2"}</Tag>
                </span>
              ) : (
                <span className="inline-flex items-center gap-2">
                  <Tag color="gray">未绑定 UI 脚本</Tag>
                  <button className="text-accent hover:underline" onClick={() => setShowBindSelect((v) => !v)}>
                    {showBindSelect ? "取消选择" : "关联已有 UI 用例"}
                  </button>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* 快速关联已有 UI 用例 */}
        {(showBindSelect || (!boundUiCase && uiTestcases.length > 0)) && (
          <div className="rounded-lg bg-bg-elevated/50 border border-border/50 px-3 py-2.5">
            <Select value={selectedUiId} onChange={(e) => pickUiCase(e.target.value)} disabled={loadingUi} className="w-full">
              <option value="">请选择项目下的 UI 自动化用例</option>
              {uiTestcases.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.level || "P2"})</option>)}
            </Select>
          </div>
        )}

        <div className="pt-1 text-xs font-semibold text-text-secondary">执行模式配置</div>

        {/* 三种执行模式 */}
        <div className="space-y-2">
          {MODE_OPTIONS.map((opt) => {
            const disabled = opt.value !== "ai_only" && !hasAvailableUiCase;
            const active = mode === opt.value;
            return (
              <button
                key={opt.value} type="button" disabled={disabled}
                onClick={() => setMode(opt.value)}
                className={`w-full text-left rounded-lg border px-3 py-2.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                  active ? "border-accent bg-accent/10" : "border-border/60 hover:border-accent/50"
                }`}
              >
                <div className="text-xs font-semibold text-text">{opt.title}</div>
                <div className="mt-0.5 text-[11px] leading-4 text-text-tertiary">{opt.desc}</div>
              </button>
            );
          })}
        </div>

        {/* 纯 AI 执行时的选项 */}
        {mode === "ai_only" && (
          <label className="flex items-start gap-2 rounded-lg border border-border/60 px-3 py-2.5 cursor-pointer hover:border-accent/50">
            <input type="checkbox" className="mt-0.5 w-3.5 h-3.5 accent-accent" checked={generateAsset} onChange={(e) => setGenerateAsset(e.target.checked)} />
            <span className="text-xs">
              <span className="block font-medium text-text">执行完成后自动生成并绑定 UI 自动化用例</span>
              <span className="mt-0.5 block text-[11px] text-text-tertiary">执行完成后将操作步骤转化为 UI 自动化脚本资产，下次可直接高速运行。</span>
            </span>
          </label>
        )}
      </div>
    </Modal>
  );
}
