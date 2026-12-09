/**
 * FIX-AIGEN-UI：「AI 生成 UI 自动化测试用例」弹窗——
 * 功能用例多选（未绑定项）→ LLM 逐条生成 UI 用例（页面+步骤）→ 真实试跑 → 通过后回写绑定。
 * 认证方式三选：使用已有登录（推荐，绑定登录态到环境配置并设为唯一激活）/ 账号密码登录（暂未支持，引导先录制）/ 无鉴权。
 */
import { useEffect, useMemo, useState } from "react";
import { Upload } from "lucide-react";
import Modal from "@/components/ui/Modal";
import { Button, Field, TextInput, TextArea, Select } from "@/components/ui/Form";
import { toast } from "@/components/ui/Toast";
import { aiGenerateService, autotestService, projectsService } from "@/api/services";
import type { UiModule, UiEnvConfig, UiAuthState } from "@/types/autotest";

interface AiGenerateUiCasesModalProps {
  open: boolean;
  projectId: string;
  onClose: () => void;
  onGenerated: () => void;
}

interface FunctionalCaseRow {
  id: string; name: string; precondition: string; uiTestcaseId: string; reviewStatus: string;
}

interface TrialResult {
  testcaseId: string; name: string; uiCaseId?: string;
  trial: string; bound: boolean; message: string;
}

const TRIAL_BADGE: Record<string, { label: string; className: string }> = {
  success: { label: "试跑通过", className: "bg-emerald-500/10 text-emerald-600" },
  failed: { label: "试跑未通过", className: "bg-danger/10 text-danger" },
  timeout: { label: "试跑超时", className: "bg-amber-500/10 text-amber-600" },
  skipped: { label: "跳过", className: "bg-slate-500/10 text-slate-500" },
  error: { label: "生成失败", className: "bg-danger/10 text-danger" },
  missing: { label: "不存在", className: "bg-slate-500/10 text-slate-500" },
};

export default function AiGenerateUiCasesModal({ open, projectId, onClose, onGenerated }: AiGenerateUiCasesModalProps) {
  const [projectName, setProjectName] = useState("");
  const [functionalCases, setFunctionalCases] = useState<FunctionalCaseRow[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [uiModules, setUiModules] = useState<UiModule[]>([]);
  const [envConfigs, setEnvConfigs] = useState<UiEnvConfig[]>([]);
  const [authStates, setAuthStates] = useState<UiAuthState[]>([]);
  const [saveModuleId, setSaveModuleId] = useState("");
  const [envConfigId, setEnvConfigId] = useState("");
  const [authMode, setAuthMode] = useState<"existing_login" | "account_password" | "none">("existing_login");
  const [authStateId, setAuthStateId] = useState("");
  const [business, setBusiness] = useState("");
  const [trialRun, setTrialRun] = useState(true);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [results, setResults] = useState<{ total: number; boundCount: number; rows: TrialResult[] } | null>(null);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    void (async () => {
      try {
        const [fcRes, modRes, envRes, authRes, projRes] = await Promise.all([
          aiGenerateService.functionalCases(projectId),
          autotestService.uiModules.list({ projectId }),
          autotestService.uiEnvConfigs.list({ projectId }),
          autotestService.uiAuthStates.list({ projectId }),
          projectsService.list(),
        ]);
        if (fcRes.ok) setFunctionalCases(fcRes.data.items || []);
        if (modRes.ok) setUiModules(modRes.data.items);
        if (envRes.ok) setEnvConfigs(envRes.data.items || []);
        if (authRes.ok) setAuthStates(authRes.data.items || []);
        if (projRes.ok) {
          const hit = (projRes.data.items || []).find((x: { id: string }) => x.id === projectId);
          if (hit) setProjectName(hit.name);
        }
        if (!envRes.ok) toast.error(envRes.error || "加载环境配置失败");
      } finally {
        setLoading(false);
      }
    })();
  }, [open, projectId]);

  /** 可选功能用例 = 未绑定 UI 用例的 */
  const available = useMemo(
    () => functionalCases.filter((c) => !String(c.uiTestcaseId || "")),
    [functionalCases],
  );
  const filteredAvailable = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return kw ? available.filter((c) => c.name.toLowerCase().includes(kw)) : available;
  }, [available, keyword]);

  const authStatesForEnv = useMemo(
    () => (envConfigId ? authStates.filter((a) => String(a.envConfigId || "") === envConfigId || true) : []),
    [authStates, envConfigId],
  );
  const selectedEnv = useMemo(() => envConfigs.find((e) => e.id === envConfigId), [envConfigs, envConfigId]);

  const togglePick = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const confirm = async () => {
    if (!selectedIds.size) { toast.error("请选择功能用例"); return; }
    if (!saveModuleId) { toast.error("请选择保存模块"); return; }
    if (!envConfigId) { toast.error("请选择环境配置"); return; }
    if (authMode === "existing_login" && !authStateId) { toast.error("使用已有登录时需选择登录态"); return; }
    setGenerating(true);
    setResults(null);
    try {
      const res = await aiGenerateService.uiFromFunctional(projectId, {
        testcaseIds: [...selectedIds],
        saveModuleId,
        envConfigId,
        authMode,
        authStateId: authMode === "existing_login" ? authStateId : "",
        businessDescription: business,
        trialRun,
      });
      if (!res.ok) { toast.error(res.error || "生成失败"); return; }
      const data = res.data;
      setResults({ total: data.total, boundCount: data.boundCount, rows: data.results || [] });
      toast.success(`生成完成：${data.generatedCount} 条 UI 用例，${data.boundCount} 条试跑通过并绑定`);
      onGenerated();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "生成失败");
    } finally {
      setGenerating(false);
    }
  };

  return (
    <Modal open={open} title="AI 生成 UI 自动化测试用例" onClose={onClose} width="max-w-2xl"
      footer={<>
        <Button variant="secondary" onClick={onClose}>取消</Button>
        <Button onClick={() => void confirm()} loading={generating}>确定</Button>
      </>}>
      <div className="space-y-4">
        <Field label="当前项目">
          <TextInput value={projectName || projectId} readOnly className="!bg-bg-elevated/60" />
        </Field>

        <Field label="功能用例" required>
          <Button variant="secondary" onClick={() => setPickerOpen((v) => !v)}>
            选择功能用例{selectedIds.size ? `（已选 ${selectedIds.size}）` : ""}
          </Button>
          <div className="mt-1.5 text-xs text-text-tertiary">已绑定 UI 用例的功能用例不可选；每条选中用例生成一条 UI 用例，试跑通过后自动回写绑定。</div>
          {pickerOpen && (
            <div className="mt-2 max-h-56 space-y-1.5 overflow-auto rounded-lg border border-border/60 p-2">
              <TextInput value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="搜索功能用例…" />
              {loading ? <div className="p-2 text-xs text-text-tertiary">加载中…</div> : filteredAvailable.length === 0 ? (
                <div className="p-2 text-xs text-text-tertiary">没有可用的功能用例（全部已绑定或暂无数据）</div>
              ) : filteredAvailable.map((c) => (
                <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-bg-elevated/60">
                  <input type="checkbox" className="accent-accent" checked={selectedIds.has(c.id)} onChange={() => togglePick(c.id)} />
                  <span className="truncate">{c.name}</span>
                </label>
              ))}
            </div>
          )}
        </Field>

        <Field label="保存模块" required>
          <Select value={saveModuleId} onChange={(e) => setSaveModuleId(e.target.value)}>
            <option value="">请选择保存目标模块</option>
            {uiModules.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </Select>
        </Field>

        <Field label="环境配置" required>
          <Select value={envConfigId} onChange={(e) => setEnvConfigId(e.target.value)}>
            <option value="">请选择环境配置</option>
            {envConfigs.map((e) => <option key={e.id} value={e.id}>{e.name}{e.baseUrl ? ` (${e.baseUrl})` : ""}</option>)}
          </Select>
          {selectedEnv?.baseUrl ? <div className="mt-1 text-xs italic text-text-tertiary">{selectedEnv.baseUrl}</div> : null}
        </Field>

        <Field label="认证方式">
          <div className="space-y-1.5 text-sm">
            {([
              { key: "existing_login", label: "使用已有登录（推荐）" },
              { key: "account_password", label: "账号密码登录" },
              { key: "none", label: "无鉴权" },
            ] as const).map((m) => (
              <label key={m.key} className="flex cursor-pointer select-none items-center gap-2">
                <input type="radio" name="aigen-ui-auth" className="accent-accent" disabled={m.key === "account_password"}
                  checked={authMode === m.key} onChange={() => setAuthMode(m.key)} />
                <span>{m.label}</span>
                {m.key === "account_password" && <span className="text-xs text-text-tertiary">（暂未支持，请先录制登录态）</span>}
              </label>
            ))}
          </div>
          {authMode === "existing_login" && (
            <div className="mt-2">
              <Select value={authStateId} onChange={(e) => setAuthStateId(e.target.value)}>
                <option value="">请选择登录态</option>
                {authStatesForEnv.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </Select>
              <div className="mt-1 text-xs text-text-tertiary">所选登录态将绑定到该环境配置并设为唯一激活，试跑时自动注入。</div>
            </div>
          )}
        </Field>

        <Field label="业务描述">
          <TextArea value={business} onChange={(e) => setBusiness(e.target.value)} rows={3}
            placeholder="可选。描述业务规则、页面状态、依赖关系等" />
        </Field>

        <label className="flex cursor-pointer select-none items-center gap-2 text-sm">
          <input type="checkbox" className="accent-accent" checked={trialRun} onChange={(e) => setTrialRun(e.target.checked)} />
          <span>生成后自动试跑（通过才回写绑定；不勾选则仅生成不绑定）</span>
        </label>

        {results && (
          <div className="rounded-lg border border-border/60 bg-bg-elevated/40 p-3">
            <div className="mb-2 text-sm font-semibold text-text">
              结果：{results.rows.length} 条处理 · {results.rows.filter((r) => r.uiCaseId).length} 条生成 · {results.boundCount} 条绑定
            </div>
            <div className="max-h-48 space-y-1.5 overflow-auto">
              {results.rows.map((r, i) => {
                const badge = TRIAL_BADGE[r.trial] || { label: r.trial, className: "bg-slate-500/10 text-slate-500" };
                return (
                  <div key={`${r.testcaseId}-${i}`} className="flex items-center justify-between gap-2 rounded border border-border/40 px-2.5 py-1.5 text-xs">
                    <span className="truncate text-text">{r.name}</span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      <span className={`rounded px-1.5 py-0.5 ${badge.className}`}>{badge.label}</span>
                      <span className="max-w-[200px] truncate text-text-tertiary" title={r.message}>{r.message}</span>
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="mt-2 flex items-center gap-1.5 text-xs text-text-tertiary">
              <Upload className="w-3 h-3" /> 生成的 UI 用例可在「测试用例」页签查看与编辑。
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
