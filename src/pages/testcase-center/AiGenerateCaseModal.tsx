import { useEffect, useMemo, useState } from "react";
import { Sparkles, Wand2, Trash2, Loader2, CheckCircle2 } from "lucide-react";
import Modal from "@/components/ui/Modal";
import { Button, Field, Select, TextArea, TextInput } from "@/components/ui/Form";
import { toast } from "@/components/ui/Toast";
import { autotestService } from "@/api/services";
import type { TestcaseModule } from "@/types/autotest";
import { TEST_TYPES, LEVELS } from "./TestcaseFormModal";

/** AI 生成的功能用例草稿（与后端 normalizeFunctionalCases 的输出对齐） */
export interface AiCaseDraft {
  name: string;
  precondition: string;
  level: string;
  testType: string;
  notes: string;
  steps: Array<{ description: string; expectedResult: string }>;
}

interface Props {
  open: boolean;
  projectId: string;
  modules: TestcaseModule[];
  defaultModuleId: string;
  onClose: () => void;
  /** 入库成功后回调（传入新建的用例 id 列表） */
  onSaved: (ids: string[]) => void;
}

/**
 * AI 智能生成测试用例弹窗
 *
 * 流程：填写需求 → 生成草稿（preview，不入库）→ 勾选需要的 → 入库。
 * 草稿可手工编辑，避免模型输出不准确时直接污染用例库。
 */
export default function AiGenerateCaseModal({ open, projectId, modules, defaultModuleId, onClose, onSaved }: Props) {
  const [requirement, setRequirement] = useState("");
  const [userHint, setUserHint] = useState("");
  const [moduleId, setModuleId] = useState(defaultModuleId);
  const [testType, setTestType] = useState("functional");
  const [level, setLevel] = useState("P2");
  const [count, setCount] = useState("3");

  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [drafts, setDrafts] = useState<AiCaseDraft[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());

  // 打开时重置（模块默认值取当前选中的模块树节点）
  useEffect(() => {
    if (!open) return;
    setRequirement("");
    setUserHint("");
    setModuleId(defaultModuleId);
    setTestType("functional");
    setLevel("P2");
    setCount("3");
    setDrafts([]);
    setSelected(new Set());
  }, [open, defaultModuleId]);

  const moduleOptions = useMemo(() => modules.map((m) => ({
    id: m.id, name: m.name, level: m.level,
  })), [modules]);

  const generate = async () => {
    if (!requirement.trim()) { toast.warning("请先填写需求描述"); return; }
    setGenerating(true);
    try {
      const res = await autotestService.generateTestcaseDrafts({
        projectId, requirement: requirement.trim(), moduleId,
        testType, level, count: Number(count) || 3, userHint: userHint.trim() || undefined,
      });
      if (!res.ok) { toast.error(res.error || "AI 生成失败"); return; }
      const items = res.data.testcases || [];
      if (!items.length) { toast.warning("模型未生成有效用例，请调整需求描述"); return; }
      setDrafts(items);
      setSelected(new Set(items.map((_, i) => i)));
      toast.success(`已生成 ${items.length} 条用例草稿`);
    } catch (err: any) {
      toast.error(String(err?.message || "AI 生成失败"));
    } finally {
      setGenerating(false);
    }
  };

  const toggle = (idx: number) => {
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(idx)) next.delete(idx); else next.add(idx);
      return next;
    });
  };

  const updateDraft = (idx: number, patch: Partial<AiCaseDraft>) => {
    setDrafts((cur) => cur.map((d, i) => (i === idx ? { ...d, ...patch } : d)));
  };

  const save = async () => {
    const picked = drafts.filter((_, i) => selected.has(i));
    if (!picked.length) { toast.warning("请至少选择一条用例"); return; }
    setSaving(true);
    try {
      // 逐条入库，便于保留用户对草稿的编辑
      let created = 0;
      const ids: string[] = [];
      for (const draft of picked) {
        const res = await autotestService.testcaseCenter.testcases.create({
          projectId, moduleId, name: draft.name, precondition: draft.precondition,
          testType: draft.testType, level: draft.level, notes: draft.notes,
          steps: draft.steps,
        } as any);
        if (res.ok) { created++; ids.push(res.data.id); }
      }
      if (!created) { toast.error("入库失败，请重试"); return; }
      toast.success(`已入库 ${created} 条用例`);
      onSaved(ids);
      onClose();
    } catch (err: any) {
      toast.error(String(err?.message || "入库失败"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title="AI 智能生成测试用例"
      onClose={onClose}
      width="max-w-4xl"
      footer={
        <>
          <span className="mr-auto text-[11px] text-text-tertiary">
            {drafts.length ? `已生成 ${drafts.length} 条 · 已选 ${selected.size} 条` : "先生成草稿，确认无误后再入库"}
          </span>
          <Button variant="secondary" onClick={onClose}>取消</Button>
          {drafts.length > 0 && (
            <Button variant="secondary" onClick={() => void generate()} loading={generating}>重新生成</Button>
          )}
          <Button onClick={() => void save()} loading={saving} disabled={!selected.size}>
            <CheckCircle2 className="w-3.5 h-3.5" /> 入库（{selected.size}）
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {/* 输入区 */}
        <div className="rounded-lg border border-border/60 bg-bg-elevated/30 p-3 space-y-3">
          <Field label="需求描述" required hint="描述被测功能或场景，AI 会据此设计用例步骤与预期结果">
            <TextArea
              value={requirement}
              onChange={(e) => setRequirement(e.target.value)}
              rows={4}
              placeholder="如：用户使用手机号+验证码登录。输入手机号后点击获取验证码，验证码 5 分钟内有效；连续 5 次错误输入则锁定账号 10 分钟。"
            />
          </Field>
          <div className="grid grid-cols-4 gap-3">
            <Field label="归属模块" hint="留空则挂在根级">
              <Select value={moduleId} onChange={(e) => setModuleId(e.target.value)}>
                <option value="">根级（未分类）</option>
                {moduleOptions.map((m) => (
                  <option key={m.id} value={m.id}>
                    {"　".repeat(Math.max(0, m.level - 1))}{m.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="测试类型">
              <Select value={testType} onChange={(e) => setTestType(e.target.value)}>
                {TEST_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </Select>
            </Field>
            <Field label="用例等级">
              <Select value={level} onChange={(e) => setLevel(e.target.value)}>
                {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
              </Select>
            </Field>
            <Field label="生成数量">
              <TextInput type="number" min={1} max={20} value={count} onChange={(e) => setCount(e.target.value)} />
            </Field>
          </div>
          <Field label="补充要求" hint="可指定覆盖重点，如「重点覆盖验证码过期与错误次数限制」">
            <TextInput
              value={userHint}
              onChange={(e) => setUserHint(e.target.value)}
              placeholder="选填：额外覆盖要求"
            />
          </Field>
          <div className="flex justify-end">
            <Button onClick={() => void generate()} loading={generating}>
              {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
              {drafts.length ? "重新生成" : "生成草稿"}
            </Button>
          </div>
        </div>

        {/* 草稿列表 */}
        {drafts.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-medium text-text-secondary">
              <Sparkles className="w-3.5 h-3.5 text-accent" />
              生成结果（可编辑后再入库）
            </div>
            {drafts.map((draft, idx) => {
              const on = selected.has(idx);
              return (
                <div
                  key={idx}
                  className={`rounded-lg border p-3 transition-colors ${on ? "border-accent/50 bg-accent/5" : "border-border/60 bg-bg-elevated/20"}`}
                >
                  <div className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => toggle(idx)}
                      className="mt-1 w-3.5 h-3.5 accent-accent shrink-0"
                      aria-label={`选择用例 ${idx + 1}`}
                    />
                    <div className="flex-1 min-w-0 space-y-2">
                      <TextInput
                        value={draft.name}
                        onChange={(e) => updateDraft(idx, { name: e.target.value })}
                        placeholder="用例名称"
                      />
                      <TextInput
                        value={draft.precondition}
                        onChange={(e) => updateDraft(idx, { precondition: e.target.value })}
                        placeholder="前置条件（可空）"
                      />
                      <div className="rounded-md border border-border/50 bg-bg-card p-2 space-y-1.5">
                        {draft.steps.map((step, si) => (
                          <div key={si} className="flex items-start gap-2">
                            <span className="mt-1.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-accent/15 text-[9px] font-medium text-accent">
                              {si + 1}
                            </span>
                            <div className="flex-1 min-w-0 grid grid-cols-2 gap-1.5">
                              <TextInput
                                value={step.description}
                                onChange={(e) => updateDraft(idx, {
                                  steps: draft.steps.map((s, i) => (i === si ? { ...s, description: e.target.value } : s)),
                                })}
                                placeholder="步骤描述"
                              />
                              <TextInput
                                value={step.expectedResult}
                                onChange={(e) => updateDraft(idx, {
                                  steps: draft.steps.map((s, i) => (i === si ? { ...s, expectedResult: e.target.value } : s)),
                                })}
                                placeholder="预期结果"
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                    <button
                      onClick={() => setDrafts((cur) => cur.filter((_, i) => i !== idx))}
                      className="mt-1 p-1 text-text-tertiary hover:text-danger shrink-0"
                      title="删除该草稿"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
