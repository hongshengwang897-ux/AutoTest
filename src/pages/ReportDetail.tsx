import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { ArrowLeft, Download, ImageIcon, Clock, FileText, AlertCircle, CheckCircle, ChevronLeft } from "lucide-react";
import StatusBadge from "@/components/StatusBadge";
import LogTerminal from "@/components/LogTerminal";
import { executionsService } from "@/api/services";
import { safeFilename } from "@/utils/report-export";

// 后端返回的执行详情/步骤结构较松散（含接口类型未声明的 error 等字段），
// 沿用原实现的宽松取值方式，避免为拆分而改动运行时行为。
type ReportExecution = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type ReportStep = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

// ===== 纯逻辑辅助函数（无状态、无副作用，移出组件） =====

// 步骤列表容错：非数组时按空数组处理
function getSteps(exec: ReportExecution): ReportStep[] {
  return Array.isArray(exec.steps) ? exec.steps : [];
}

// 通过数统计
function countPassed(steps: ReportStep[]): number {
  return steps.filter((s) => s.status === "pass").length;
}

// 时间戳格式化（空值显示 "-"，非法值兜底显示 "—"）
function formatDateTime(value: string | number | undefined | null): string {
  if (!value) return "-";
  const date = new Date(value);
  // FIX-D5: 非法时间值（解析为 Invalid Date）不再直接渲染 "Invalid Date"，兜底显示 "—"
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("zh-CN");
}

// 持续时间格式化（毫秒 → 秒，无效值显示 "-"）
function formatDuration(value: number | undefined | null): string {
  return value ? `${(value / 1000).toFixed(1)} 秒` : "-";
}

// 通过率格式化（无步骤显示 "-"）
function formatPassRate(steps: ReportStep[], passCount: number): string {
  return steps.length > 0 ? `${((passCount / steps.length) * 100).toFixed(0)}%` : "-";
}

// 单步骤耗时文本（毫秒 → 秒）
function formatStepDuration(value: number): string {
  return (value / 1000).toFixed(1);
}

// 步骤序号圆标配色
function stepBadgeClass(status: string): string {
  return status === "pass" ? "bg-success/20 text-success" : status === "fail" ? "bg-danger/20 text-danger" : "bg-muted/20 text-muted";
}

// 步骤动作描述（导航/点击/填充带图标前缀）
function describeStepAction(step: ReportStep): string {
  return step.action === 'navigate' ? `🌐 ${step.selector}` : step.action === 'click' ? `🖱 ${step.selector}` : step.action === 'fill' ? `⌨ ${step.selector}` : `${step.action}: ${step.selector}`;
}

// 截图地址归一化为 dataURL
function toScreenshotSrc(src: string): string {
  return src.startsWith("data:") ? src : `data:image/png;base64,${src}`;
}

// 报告 JSON 文件名（FIX-D5: 用例名经 safeFilename 清洗，规避非法字符与 Windows 保留名）
function buildReportFileName(exec: ReportExecution): string {
  return `${safeFilename(String(exec.caseName || "report"))}-${safeFilename(String(exec.id || "execution"))}.json`;
}

// 把执行详情序列化为 JSON 并触发浏览器下载
function downloadReportJson(exec: ReportExecution) {
  const blob = new Blob([JSON.stringify(exec, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = buildReportFileName(exec);
  link.click();
  URL.revokeObjectURL(url);
}

// FIX-D5: 加载失败类型——404（报告不存在）与其他错误（附 HTTP 信息，可重试）分开呈现
type LoadFailure = { kind: "not_found" } | { kind: "error"; message: string };

// 拉取执行详情；id 缺失时保持加载态（与原实现一致）
async function loadExecution(id: string | undefined, deps: {
  setExec: (exec: ReportExecution) => void;
  setLoading: (loading: boolean) => void;
  setFailure: (failure: LoadFailure | null) => void;
}) {
  if (!id) return;
  const res = await executionsService.getById(id);
  if (res.ok) {
    deps.setExec(res.data);
    deps.setFailure(null);
  } else if (res.status === 404) {
    // FIX-D5: 404 单独呈现「报告不存在」
    deps.setExec(null);
    deps.setFailure({ kind: "not_found" });
  } else {
    // FIX-D5: 其他错误显示「加载失败：HTTP xxx」，可重试
    deps.setExec(null);
    deps.setFailure({ kind: "error", message: res.error || (res.status > 0 ? `HTTP ${res.status}` : "网络错误") });
  }
  deps.setLoading(false);
}

// ===== 子渲染组件（同文件、显式 props、无 Hooks） =====

// 报告不存在占位
function ReportNotFound({ onBack }: { onBack: () => void }) {
  return <div className="flex flex-col items-center justify-center h-64">
    <p className="text-text-tertiary">报告不存在</p>
    <button className="btn-secondary mt-3" onClick={onBack}>返回列表</button>
  </div>;
}

// 顶部标题栏：返回、用例名与状态、下载报告
function ReportHeader({ caseName, status, executionId, startTime, onBack, onDownload }: {
  caseName: string;
  status: string;
  executionId: string;
  startTime: string | number | undefined | null;
  onBack: () => void;
  onDownload: () => void;
}) {
  return (
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-4">
        <button onClick={onBack} className="p-1.5 rounded-lg hover:bg-bg-elevated text-text-secondary hover:text-text transition-colors">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div>
          <div className="flex items-center gap-3 mb-1">
            <h1 className="text-xl font-bold">{caseName}</h1>
            <StatusBadge status={status} size="md" />
          </div>
          <p className="text-sm text-text-tertiary">执行ID: {executionId} · {formatDateTime(startTime)}</p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <button className="btn-secondary" onClick={onDownload}><Download className="w-4 h-4" /> 下载报告</button>
      </div>
    </div>
  );
}

// 概览三卡：开始时间 / 持续时间 / 通过率
function SummaryCards({ startTime, duration, passRate }: {
  startTime: string | number | undefined | null;
  duration: number | undefined | null;
  passRate: string;
}) {
  return (
    <div className="grid grid-cols-3 gap-4">
      <div className="card p-5">
        <div className="flex items-center gap-2 text-sm text-text-tertiary mb-2"><Clock className="w-4 h-4" /> 开始时间</div>
        <div className="font-medium">{formatDateTime(startTime)}</div>
      </div>
      <div className="card p-5">
        <div className="flex items-center gap-2 text-sm text-text-tertiary mb-2"><Clock className="w-4 h-4" /> 持续时间</div>
        <div className="font-medium">{formatDuration(duration)}</div>
      </div>
      <div className="card p-5">
        <div className="flex items-center gap-2 text-sm text-text-tertiary mb-2"><CheckCircle className="w-4 h-4" /> 通过率</div>
        <div className="font-medium text-success">{passRate}</div>
      </div>
    </div>
  );
}

// 单个步骤行：序号圆标 + 动作描述 + 耗时/状态 + 错误信息
function StepItem({ step, index }: { step: ReportStep; index: number }) {
  return (
    <div className="flex items-center gap-4">
      <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${stepBadgeClass(step.status)}`}>
        {step.status === "pass" ? <CheckCircle className="w-4 h-4" /> : step.status === "fail" ? <AlertCircle className="w-4 h-4" /> : index + 1}
      </div>
      <div className="flex-1 p-3 bg-bg-elevated/50 rounded-lg">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">{describeStepAction(step)}</span>
          <div className="flex items-center gap-2">
            {step.duration > 0 && <span className="text-xs text-text-tertiary">{formatStepDuration(step.duration)}s</span>}
            <StatusBadge status={step.status} size="sm" />
          </div>
        </div>
        {step.error && <div className="mt-2 text-xs text-danger bg-danger/10 px-2 py-1.5 rounded">{step.error}</div>}
      </div>
    </div>
  );
}

// 步骤详情卡片
function StepList({ steps }: { steps: ReportStep[] }) {
  return (
    <div className="card p-5">
      <h3 className="text-sm font-semibold mb-4 flex items-center gap-2"><FileText className="w-4 h-4 text-accent" /> 步骤详情</h3>
      <div className="space-y-2">
        {steps.map((step, i) => <StepItem key={step.id || i} step={step} index={i} />)}
        {steps.length === 0 && <div className="text-center py-8 text-text-tertiary text-sm">暂无步骤数据</div>}
      </div>
    </div>
  );
}

// 截图预览侧栏卡片
function ScreenshotPanel({ screenshots }: { screenshots: unknown }) {
  return (
    <div className="space-y-4">
      <div className="card p-5">
        <h3 className="text-sm font-semibold mb-4 flex items-center gap-2"><ImageIcon className="w-4 h-4 text-accent" /> 截图预览</h3>
        {Array.isArray(screenshots) && screenshots.length > 0 ? (
          <div className="space-y-2">{screenshots.map((src: string, index: number) => <img key={index} src={toScreenshotSrc(src)} alt={`执行截图 ${index + 1}`} className="w-full rounded border border-border" />)}</div>
        ) : <div className="text-center py-8 text-text-tertiary text-sm">暂无截图</div>}
      </div>
    </div>
  );
}

// 底部返回栏
function BackBar({ onBack }: { onBack: () => void }) {
  return (
    <div className="flex items-center justify-between">
      <button onClick={onBack} className="btn-secondary"><ChevronLeft className="w-4 h-4" /> 返回列表</button>
    </div>
  );
}

export default function ReportDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [exec, setExec] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<LoadFailure | null>(null); // FIX-D5: 加载失败状态

  useEffect(() => {
    loadExecution(id, { setExec, setLoading, setFailure });
  }, [id]);

  // FIX-D5: 重试按钮——清空失败态后重新拉取
  const retry = () => {
    setFailure(null);
    setLoading(true);
    void loadExecution(id, { setExec, setLoading, setFailure });
  };

  if (loading) return <div className="flex items-center justify-center h-64 text-text-tertiary">加载中...</div>;
  // FIX-D5: 非法 id/请求异常等其他错误（含「加载失败：HTTP xxx」），与 404 分开展示
  if (failure?.kind === "error") return (
    <div className="flex flex-col items-center justify-center h-64">
      <p className="text-danger">加载失败：{failure.message}</p>
      <div className="mt-3 flex gap-2">
        <button className="btn-secondary" onClick={retry}>重试</button>
        <button className="btn-secondary" onClick={() => navigate("/reports")}>返回列表</button>
      </div>
    </div>
  );
  // FIX-D5: 仅 404（报告不存在）走该占位
  if (!exec) return <ReportNotFound onBack={() => navigate("/reports")} />;

  const steps = getSteps(exec);
  const passRate = formatPassRate(steps, countPassed(steps));
  const goBack = () => navigate("/reports");

  return (
    <div className="space-y-6 animate-fade-in">
      <ReportHeader caseName={exec.caseName} status={exec.status} executionId={exec.id} startTime={exec.startTime} onBack={goBack} onDownload={() => downloadReportJson(exec)} />

      <SummaryCards startTime={exec.startTime} duration={exec.duration} passRate={passRate} />

      <div className="grid grid-cols-3 gap-4">
        <div className="col-span-2 space-y-4">
          <StepList steps={steps} />
          <LogTerminal logs={Array.isArray(exec.logs) ? exec.logs : []} title="执行日志" />
        </div>

        <ScreenshotPanel screenshots={exec.screenshots} />
      </div>

      <BackBar onBack={goBack} />
    </div>
  );
}
