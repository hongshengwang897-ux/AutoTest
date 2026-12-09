/**
 * FIX-AIGEN：「AI 探索」页签重构为「AI 生成测试用例」——
 * 需求文档 + 需求模块级联多选 + 四种生成模式 + 七种测试类型 + 提示词/知识库/保存模块。
 * 生成结果入库为场景用例（保存模块 → group_id 承载归属），在「测试用例」页签可见。
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import Modal from "@/components/ui/Modal";
import { Button, Field, TextInput, Select } from "@/components/ui/Form";
import { toast } from "@/components/ui/Toast";
import { requirementReviewService, knowledgeService, aiGenerateService, autotestService, projectsService } from "@/api/services";
import type { RequirementDocument, RequirementModule, KnowledgeBase } from "@/types/p3";
import type { ApiModule } from "@/types/autotest";

const GEN_MODES = [
  { key: "full", label: "完整生成", hint: "生成含前置、步骤摘要、预期结果的完整用例" },
  { key: "titles", label: "标题生成", hint: "只生成用例标题清单，速度快" },
  { key: "kb_supplement", label: "知识库补全", hint: "结合知识库找出需求未覆盖的场景，生成补充用例（需选知识库）" },
  { key: "knowledge", label: "知识生成", hint: "以知识库资料为主要依据生成用例（需选知识库）" },
] as const;

const TEST_TYPES = [
  { key: "smoke", label: "冒烟测试" },
  { key: "functional", label: "功能测试" },
  { key: "boundary", label: "边界测试" },
  { key: "exception", label: "异常测试" },
  { key: "permission", label: "权限测试" },
  { key: "security", label: "安全测试" },
  { key: "compatibility", label: "兼容性测试" },
] as const;

interface AiGeneratePageProps {
  projectId: string;
}

export default function ExplorePage({ projectId }: AiGeneratePageProps) {
  // ── 数据 ──
  const [docs, setDocs] = useState<RequirementDocument[]>([]);
  const [modules, setModules] = useState<RequirementModule[]>([]);
  const [prompts, setPrompts] = useState<Array<{ id: string; name: string }>>([]);
  const [kbs, setKbs] = useState<KnowledgeBase[]>([]);
  const [apiModules, setApiModules] = useState<ApiModule[]>([]);
  const [loadError, setLoadError] = useState("");
  const [projectName, setProjectName] = useState("");

  // ── 表单 ──
  const [genMode, setGenMode] = useState<(typeof GEN_MODES)[number]["key"]>("full");
  const [testTypes, setTestTypes] = useState<Set<string>>(new Set(["functional"]));
  const [documentId, setDocumentId] = useState("");
  const [moduleIds, setModuleIds] = useState<Set<string>>(new Set());
  const [promptId, setPromptId] = useState("");
  const [knowledgeBaseId, setKnowledgeBaseId] = useState("");
  const [saveModuleId, setSaveModuleId] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [result, setResult] = useState<{ created: number; cases: Array<{ id: string; name: string; testType: string }>; tokensUsed: number } | null>(null);

  const needsKb = genMode === "kb_supplement" || genMode === "knowledge";

  const loadAll = useCallback(async () => {
    setLoadError("");
    try {
      const [docRes, promptRes, kbRes, modRes] = await Promise.all([
        requirementReviewService.list(projectId),
        aiGenerateService.prompts(projectId),
        knowledgeService.listBases(projectId),
        autotestService.apiModules.list({ projectId }),
      ]);
      if (docRes.ok) setDocs(docRes.data.items || []);
      if (promptRes.ok) setPrompts(promptRes.data.items || []);
      if (kbRes.ok) setKbs(kbRes.data.items || []);
      if (modRes.ok) setApiModules(modRes.data.items);
      if (!docRes.ok) setLoadError(docRes.error || "加载需求文档失败");
      // 项目名（只读展示）
      const pRes = await projectsService.list();
      if (pRes.ok) {
        const hit = (pRes.data.items || []).find((x: { id: string }) => x.id === projectId);
        if (hit) setProjectName(hit.name);
      }
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : "加载数据失败");
    }
  }, [projectId]);

  useEffect(() => { void loadAll(); }, [loadAll]);

  /** 需求文档切换 → 拉取该文档的需求模块（级联），清空已选模块 */
  const pickDocument = async (id: string) => {
    setDocumentId(id);
    setModuleIds(new Set());
    setModules([]);
    if (!id) return;
    const res = await requirementReviewService.get(id, projectId);
    if (res.ok) setModules(res.data.modules || []);
    else toast.error(res.error || "加载需求模块失败");
  };

  const toggleModule = (id: string) => {
    setModuleIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleTestType = (key: string) => {
    setTestTypes((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const validate = (): string => {
    if (!documentId) return "请选择需求文档";
    if (!moduleIds.size) return "请先选择需求文档后多选需求模块";
    if (!testTypes.size) return "请至少勾选一种测试类型";
    if (!promptId) return "请选择提示词";
    if (!saveModuleId) return "请选择保存模块";
    if (needsKb && !knowledgeBaseId) return `「${GEN_MODES.find((m) => m.key === genMode)?.label}」需要选择知识库`;
    return "";
  };

  const generate = async () => {
    const problem = validate();
    if (problem) { toast.error(problem); return; }
    setConfirmOpen(false);
    setGenerating(true);
    setResult(null);
    try {
      const res = await aiGenerateService.fromRequirement(projectId, {
        documentId,
        moduleIds: [...moduleIds],
        promptId,
        knowledgeBaseId: needsKb || knowledgeBaseId ? knowledgeBaseId : "",
        saveModuleId,
        genMode,
        testTypes: [...testTypes],
      });
      if (!res.ok) { toast.error(res.error || "生成失败"); return; }
      if (res.data.ok) {
        setResult({ created: res.data.created, cases: res.data.cases || [], tokensUsed: res.data.tokensUsed });
        toast.success(`已生成 ${res.data.created} 条用例并保存到模块`);
      } else {
        toast.error(res.data.message || "未能生成用例");
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "生成失败");
    } finally {
      setGenerating(false);
    }
  };

  const saveModuleName = useMemo(() => apiModules.find((m) => m.id === saveModuleId)?.name || "", [apiModules, saveModuleId]);
  const selectedDoc = docs.find((d) => d.id === documentId);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="rounded-lg border border-border/60 bg-bg-elevated/40 p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-text">AI 生成测试用例</h3>
          <span className="text-xs text-text-tertiary">需求驱动 · 结果保存为场景用例</span>
        </div>

        {loadError ? (
          <div className="rounded-lg border border-danger/30 bg-danger/5 p-3 text-xs text-danger">
            {loadError}
            <Button variant="secondary" onClick={() => void loadAll()} className="ml-3 !py-1 !px-2">重试</Button>
          </div>
        ) : null}

        {/* 当前项目 + 生成模式 */}
        <div className="mb-3 grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-sm">
          <span className="text-text-secondary">当前项目</span>
          <TextInput value={projectName || projectId} readOnly className="!bg-bg-elevated/60" />
          <span className="text-text-secondary">生成模式</span>
          <div className="flex flex-wrap gap-1.5">
            {GEN_MODES.map((m) => (
              <button key={m.key} type="button" title={m.hint}
                className={`rounded-md px-3 py-1 text-xs transition-colors ${genMode === m.key ? "bg-accent text-white" : "bg-bg-elevated/60 text-text-secondary hover:text-text"}`}
                onClick={() => setGenMode(m.key)}>
                {m.label}
              </button>
            ))}
          </div>
        </div>
        <div className="mb-3 text-xs text-text-tertiary">{GEN_MODES.find((m) => m.key === genMode)?.hint}</div>

        {/* 测试类型 */}
        <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          {TEST_TYPES.map((t) => (
            <label key={t.key} className="flex cursor-pointer select-none items-center gap-1.5">
              <input type="checkbox" className="accent-accent" checked={testTypes.has(t.key)} onChange={() => toggleTestType(t.key)} />
              <span>{t.label}</span>
            </label>
          ))}
        </div>

        {/* 需求文档 → 需求模块 */}
        <div className="mb-3 grid grid-cols-2 gap-3">
          <Field label="需求文档" required>
            <Select value={documentId} onChange={(e) => void pickDocument(e.target.value)}>
              <option value="">请选择</option>
              {docs.map((d) => <option key={d.id} value={d.id}>{d.title}（{d.wordCount} 字）</option>)}
            </Select>
          </Field>
          <Field label={`需求模块${documentId ? `（已选 ${moduleIds.size}）` : ""}`} required>
            <Select value="" onChange={(e) => { if (e.target.value) toggleModule(e.target.value); }} disabled={!documentId}>
              <option value="">{documentId ? (modules.length ? "多选需求模块…" : "该文档暂无需求模块（请先在需求评审中拆分）") : "请先选择需求文档"}</option>
              {modules.filter((m) => !moduleIds.has(m.id)).map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
            </Select>
            {moduleIds.size > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {[...moduleIds].map((id) => {
                  const m = modules.find((x) => x.id === id);
                  return (
                    <span key={id} className="inline-flex items-center gap-1 rounded bg-accent/10 px-1.5 py-0.5 text-xs text-accent">
                      {m?.title || id}
                      <button type="button" className="text-accent/70 hover:text-danger" onClick={() => toggleModule(id)}>×</button>
                    </span>
                  );
                })}
              </div>
            )}
          </Field>
        </div>

        {/* 提示词 / 知识库 / 保存模块 */}
        <div className="grid grid-cols-3 gap-3">
          <Field label="选择提示词" required>
            <Select value={promptId} onChange={(e) => setPromptId(e.target.value)}>
              <option value="">请选择</option>
              {prompts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
          <Field label={needsKb ? "知识库（本模式必选）" : "知识库"}>
            <Select value={knowledgeBaseId} onChange={(e) => setKnowledgeBaseId(e.target.value)}>
              <option value="">不使用知识库</option>
              {kbs.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
            </Select>
          </Field>
          <Field label="保存模块" required>
            <Select value={saveModuleId} onChange={(e) => setSaveModuleId(e.target.value)}>
              <option value="">请选择</option>
              {apiModules.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Select>
          </Field>
        </div>

        <div className="mt-4 flex items-center justify-between">
          <span className="text-xs text-text-tertiary">
            {selectedDoc ? `将基于「${selectedDoc.title}」的 ${moduleIds.size} 个需求模块生成，用例保存为场景用例${saveModuleName ? `（${saveModuleName}）` : ""}。` : "选择需求文档后开始生成。"}
          </span>
          <Button onClick={() => { const p = validate(); if (p) { toast.error(p); return; } setConfirmOpen(true); }} loading={generating}>
            生成用例
          </Button>
        </div>
      </div>

      {/* 生成结果 */}
      {result && (
        <div className="rounded-lg border border-border/60 bg-bg-elevated/40 p-4">
          <div className="mb-2 text-sm font-semibold text-text">生成结果：{result.created} 条用例 · {result.tokensUsed} tokens</div>
          <div className="max-h-64 space-y-1.5 overflow-auto">
            {result.cases.map((c) => (
              <div key={c.id} className="flex items-center justify-between rounded border border-border/40 px-2.5 py-1.5 text-xs">
                <span className="text-text">{c.name}</span>
                <span className="text-text-tertiary">{c.testType}</span>
              </div>
            ))}
          </div>
          <div className="mt-2 text-xs text-text-tertiary">可在「测试用例」页签查看与编辑生成的场景用例。</div>
        </div>
      )}

      {/* 确认弹窗 */}
      <Modal open={confirmOpen} title="确认生成" onClose={() => setConfirmOpen(false)}
        footer={<>
          <Button variant="secondary" onClick={() => setConfirmOpen(false)}>取消</Button>
          <Button onClick={() => void generate()} loading={generating}>确定生成</Button>
        </>}>
        <div className="space-y-2 text-sm text-text-secondary">
          <div>模式：{GEN_MODES.find((m) => m.key === genMode)?.label}</div>
          <div>测试类型：{TEST_TYPES.filter((t) => testTypes.has(t.key)).map((t) => t.label).join("、") || "（未选）"}</div>
          <div>需求文档：{selectedDoc?.title || "—"}</div>
          <div>需求模块：{[...moduleIds].map((id) => modules.find((m) => m.id === id)?.title).filter(Boolean).join("、") || "—"}</div>
          <div>知识库：{knowledgeBaseId ? (kbs.find((k) => k.id === knowledgeBaseId)?.name || "—") : "不使用"}</div>
          <div>保存模块：{saveModuleName || "—"}</div>
          <div className="text-xs text-text-tertiary">生成依赖已启用的 LLM 配置，复杂需求可能需要 30 秒以上。</div>
        </div>
      </Modal>
    </div>
  );
}
