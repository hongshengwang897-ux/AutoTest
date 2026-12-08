/**
 * UI 自动化 — AI 探索页签（对齐 WHartTest 探索）
 * 需求描述 → LLM 设计探索计划（页面 + 元素 + 场景用例 + 步骤）→ 预览 → 一键落地
 */
import { useState } from "react";
import { Sparkles, Loader2, CheckCircle2, XCircle, FolderTree, Wand2, X } from "lucide-react";
import { autotestService } from "@/api/services";
import { Field, TextInput, TextArea, Button } from "@/components/ui/Form";
import { toast } from "@/components/ui/Toast";
import KbDocPicker, { KB_INSERT_MAX_CHARS } from "@/components/KbDocPicker";
import SkillPicker, { type PickedSkill } from "@/components/SkillPicker";

const LEVEL_COLOR: Record<string, string> = { P0: "text-danger", P1: "text-warning", P2: "text-accent", P3: "text-text-tertiary" };

export default function UiExplorePage({ projectId, defaultModuleId = "" }: { projectId: string; defaultModuleId?: string }) {
  const [requirement, setRequirement] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [userHint, setUserHint] = useState("");
  const [moduleId, setModuleId] = useState(defaultModuleId);
  const [selectedSkillId, setSelectedSkillId] = useState("");
  const [selectedSkillName, setSelectedSkillName] = useState("");
  const [previewing, setPreviewing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [plan, setPlan] = useState<any | null>(null);

  // 选择 Skill：其指令将注入探索提示词
  const pickSkill = (skill: PickedSkill) => {
    setSelectedSkillId(skill.id);
    setSelectedSkillName(skill.name);
    toast.success(`已选择 Skill「${skill.name}」，探索提示词将注入其指令`);
  };
  const clearSkill = () => { setSelectedSkillId(""); setSelectedSkillName(""); };

  // 从知识库引入需求文档作为探索上下文——追加到需求描述
  const insertKbDoc = (title: string, content: string) => {
    const clipped = content.length > KB_INSERT_MAX_CHARS ? content.slice(0, KB_INSERT_MAX_CHARS) + "\n…（已截断）" : content;
    setRequirement((prev) => (prev.trim() ? `${prev}\n\n【参考文档：${title}】\n${clipped}` : `【参考文档：${title}】\n${clipped}`));
    toast.success(`已引入「${title}」（${clipped.length} 字），已追加到需求描述`);
  };

  const preview = async () => {
    if (!requirement.trim()) { toast.warning("请填写需求描述"); return; }
    setPreviewing(true);
    setPlan(null);
    try {
      const res = await autotestService.uiExplorePreview({
        projectId, requirement: requirement.trim(), baseUrl: baseUrl.trim() || undefined,
        userHint: userHint.trim() || undefined, skillId: selectedSkillId || undefined,
      });
      if (!res.ok) { toast.error(res.error || "探索失败"); return; }
      setPlan(res.data);
      toast.success(`探索完成：${res.data.caseTotal} 个用例 / ${res.data.pageTotal} 个页面 / ${res.data.stepTotal} 个有效步骤`);
    } finally {
      setPreviewing(false);
    }
  };

  const apply = async () => {
    if (!plan) return;
    setApplying(true);
    try {
      const res = await autotestService.uiExploreApply({ projectId, moduleId: moduleId || undefined, plan });
      if (!res.ok) { toast.error(res.error || "落地失败"); return; }
      toast.success(`已落地！创建 ${res.data.pageTotal} 个页面、${res.data.elementTotal} 个元素、${res.data.caseTotal} 个用例（${res.data.stepTotal} 步）。可在「页面管理」「测试用例」页签查看`);
      setPlan(null);
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="h-full overflow-auto space-y-3">
      <div className="rounded-lg border border-border/60 bg-bg-card p-4 space-y-3 shrink-0">
        <div className="flex items-center gap-2 text-sm font-semibold"><Sparkles className="w-4 h-4 text-accent" />UI 探索来源</div>
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs text-text-tertiary">技能增强：</span>
          <SkillPicker projectId={projectId} onPick={pickSkill} />
          {selectedSkillName && (
            <span className="inline-flex items-center gap-1 rounded bg-accent/10 px-2 py-0.5 text-[11px] text-accent">
              {selectedSkillName}
              <button type="button" onClick={clearSkill} className="rounded-full p-0.5 hover:bg-accent/20" title="移除 Skill"><X className="h-3 w-3" /></button>
            </span>
          )}
          <span className="text-[11px] text-text-tertiary">选中的 Skill 指令将注入探索提示词</span>
        </div>
        <Field label="需求描述" required hint="描述被测页面与交互流程，例如：登录页有用户名/密码输入框和登录按钮，输入 admin/123456 点击登录应进入首页并显示欢迎语">
          <div className="space-y-1.5">
            <div className="flex justify-end"><KbDocPicker projectId={projectId} onInsert={insertKbDoc} /></div>
            <TextArea value={requirement} onChange={(e) => setRequirement(e.target.value)} rows={4} placeholder="描述页面结构、元素与期望交互，或从知识库引入需求文档…" />
          </div>
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="站点 baseUrl（可选）"><TextInput value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://…（页面 url 用相对路径）" className="font-mono" /></Field>
          <Field label="补充要求（可选）"><TextInput value={userHint} onChange={(e) => setUserHint(e.target.value)} placeholder="如：覆盖空用户名提交异常" /></Field>
          <Field label="归属模块" hint="留空为根级">
            <TextInput value={moduleId} onChange={(e) => setModuleId(e.target.value)} placeholder="（可选模块 ID）" className="font-mono" />
          </Field>
        </div>
        <div className="flex items-center justify-between">
          <p className="text-[11px] text-text-tertiary">需要先在「AI 能力 → LLM 配置」启用模型。探索计划不会直接落库，预览确认后一键应用。</p>
          <Button onClick={() => void preview()} loading={previewing} className="!py-2 !px-4">
            {previewing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />} {previewing ? "探索中…" : "开始探索"}
          </Button>
        </div>
      </div>

      {plan && (
        <div className="rounded-lg border border-border/60 bg-bg-card p-4 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold"><FolderTree className="w-4 h-4 text-accent" />探索计划
              <span className="text-xs font-normal text-text-tertiary">{plan.pageTotal} 页面 / {plan.elementTotal} 元素 / {plan.caseTotal} 用例 / {plan.stepTotal} 有效步骤</span>
            </div>
            <Button onClick={() => void apply()} loading={applying} className="!py-2 !px-4"><CheckCircle2 className="w-4 h-4" /> 应用到项目</Button>
          </div>
          {plan.summary && <p className="text-xs text-text-secondary bg-bg-elevated/40 rounded-lg p-2.5">{plan.summary}</p>}

          <div>
            <div className="text-xs font-semibold text-text-secondary mb-1.5">将创建的页面与元素</div>
            <div className="grid grid-cols-2 gap-2">
              {plan.pages.map((pg: any, i: number) => (
                <div key={i} className="rounded-lg border border-border/60 p-2.5 text-xs">
                  <div className="flex items-center gap-2"><span className="font-medium">{pg.name}</span><span className="font-mono text-[10px] text-text-tertiary">{pg.url || "—"}</span><span className="ml-auto text-[10px] text-text-tertiary">{pg.elements.length} 元素</span></div>
                  <div className="mt-1 space-y-0.5">
                    {pg.elements.map((el: any) => (
                      <div key={el.key} className="flex items-center gap-1.5 text-[11px]">
                        <span className="text-text-secondary">{el.name}</span>
                        <span className="font-mono text-[10px] text-accent">{el.locatorType}={el.locatorValue}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="text-xs font-semibold text-text-secondary mb-1.5">场景用例</div>
            <div className="space-y-2">
              {plan.cases.map((c: any, i: number) => (
                <div key={i} className="rounded-lg border border-border/60 p-3 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs">
                    <span className={`font-bold ${LEVEL_COLOR[c.level] || "text-text-tertiary"}`}>{c.level}</span>
                    <span className="font-medium">{c.name}</span>
                    <span className="ml-auto text-[10px] text-text-tertiary">{c.validStepCount}/{c.stepCount} 有效步骤</span>
                  </div>
                  {c.summary && <div className="text-[11px] text-text-tertiary">{c.summary}</div>}
                  <div className="space-y-0.5">
                    {c.steps.map((s: any, j: number) => (
                      <div key={j} className="flex items-center gap-2 text-[11px]">
                        {s.valid ? <CheckCircle2 className="w-3 h-3 text-success shrink-0" /> : <XCircle className="w-3 h-3 text-danger shrink-0" />}
                        <span className="text-text-secondary w-24 truncate" title={s.name}>{s.name}</span>
                        <span className="font-mono text-accent shrink-0">{s.opeKey}</span>
                        <span className="text-text-tertiary truncate flex-1">{s.selectorPreview}{Object.keys(s.opeValue || {}).length ? ` · ${JSON.stringify(s.opeValue)}` : ""}</span>
                      </div>
                    ))}
                  </div>
                  {c.validStepCount < c.stepCount && <div className="text-[10px] text-warning">⚠ 非法步骤（未知操作/未定义元素）在落地时会被跳过</div>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
