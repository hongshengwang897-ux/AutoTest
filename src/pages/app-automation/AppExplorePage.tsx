/**
 * APP 自动化 — AI 探索页签（对齐 WHartTest 探索）
 * 需求描述 → LLM 设计探索计划（场景用例 + Appium 步骤）→ 预览 → 一键落地（可选自动创建模块）
 */
import { useState } from "react";
import { Sparkles, Loader2, CheckCircle2, XCircle, Wand2, X } from "lucide-react";
import { autotestService } from "@/api/services";
import { Field, TextInput, TextArea, Button } from "@/components/ui/Form";
import { toast } from "@/components/ui/Toast";
import KbDocPicker, { KB_INSERT_MAX_CHARS } from "@/components/KbDocPicker";
import SkillPicker, { type PickedSkill } from "@/components/SkillPicker";

const LEVEL_COLOR: Record<string, string> = { P0: "text-danger", P1: "text-warning", P2: "text-accent", P3: "text-text-tertiary" };

export default function AppExplorePage({ projectId, defaultModuleId = "" }: { projectId: string; defaultModuleId?: string }) {
  const [requirement, setRequirement] = useState("");
  const [userHint, setUserHint] = useState("");
  const [moduleId, setModuleId] = useState(defaultModuleId);
  const [createModule, setCreateModule] = useState(true);
  const [moduleName, setModuleName] = useState("");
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
      const res = await autotestService.appAutomation.explorePreview({
        projectId, requirement: requirement.trim(), userHint: userHint.trim() || undefined,
        skillId: selectedSkillId || undefined,
      });
      if (!res.ok) { toast.error(res.error || "探索失败"); return; }
      setPlan(res.data);
      toast.success(`探索完成：${res.data.caseTotal} 个用例 / ${res.data.stepTotal} 个有效步骤`);
    } finally {
      setPreviewing(false);
    }
  };

  const apply = async () => {
    if (!plan) return;
    setApplying(true);
    try {
      const res = await autotestService.appAutomation.exploreApply({
        projectId, moduleId: moduleId || undefined,
        createModule: !moduleId && createModule, moduleName: moduleName.trim() || undefined, plan,
      });
      if (!res.ok) { toast.error(res.error || "落地失败"); return; }
      const parts = [`创建 ${res.data.caseTotal} 个用例（${res.data.stepTotal} 步）`];
      if (res.data.moduleCreated) parts.push("已新建模块");
      toast.success(`已落地！${parts.join("；")}。可在「测试用例」页签查看`);
      setPlan(null);
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="h-full overflow-auto space-y-3">
      <div className="rounded-lg border border-border/60 bg-bg-card p-4 space-y-3 shrink-0">
        <div className="flex items-center gap-2 text-sm font-semibold"><Sparkles className="w-4 h-4 text-accent" />APP 探索来源</div>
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
        <Field label="需求描述" required hint="描述被测 App 的页面与交互，例如：启动 App 后在登录页输入用户名密码点击登录按钮，成功进入首页">
          <div className="space-y-1.5">
            <div className="flex justify-end"><KbDocPicker projectId={projectId} onInsert={insertKbDoc} /></div>
            <TextArea value={requirement} onChange={(e) => setRequirement(e.target.value)} rows={4} placeholder="描述 App 页面结构、控件与期望交互，或从知识库引入需求文档…" />
          </div>
        </Field>
        <Field label="补充要求（可选）"><TextInput value={userHint} onChange={(e) => setUserHint(e.target.value)} placeholder="如：覆盖空输入提交、返回取消登录" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="归属模块 ID（可选）" hint="留空可自动创建模块">
            <TextInput value={moduleId} onChange={(e) => setModuleId(e.target.value)} placeholder="（可选模块 ID）" className="font-mono" />
          </Field>
          <Field label="自动创建的模块名（可选）">
            <TextInput value={moduleName} onChange={(e) => setModuleName(e.target.value)} placeholder="留空用「App 名 探索」" disabled={!!moduleId} />
          </Field>
        </div>
        <div className="flex items-center justify-between flex-wrap gap-2">
          <label className="flex items-center gap-1.5 text-xs cursor-pointer">
            <input type="checkbox" className="w-3.5 h-3.5 accent-accent" checked={createModule} onChange={(e) => setCreateModule(e.target.checked)} disabled={!!moduleId} />
            未选模块时自动创建模块承载探索用例
          </label>
          <Button onClick={() => void preview()} loading={previewing} className="!py-2 !px-4">
            {previewing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />} {previewing ? "探索中…" : "开始探索"}
          </Button>
        </div>
        <p className="text-[11px] text-text-tertiary">需要先在「AI 能力 → LLM 配置」启用模型。步骤动作限定 Appium 白名单（launch_app/click/input/swipe/back/wait/assert/screenshot/close_app）。</p>
      </div>

      {plan && (
        <div className="rounded-lg border border-border/60 bg-bg-card p-4 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <span>探索计划</span>
              {plan.appName && <span className="rounded bg-accent/10 text-accent px-2 py-0.5 text-[11px]">{plan.appName}</span>}
              <span className="text-xs font-normal text-text-tertiary">{plan.caseTotal} 用例 / {plan.stepTotal} 有效步骤</span>
            </div>
            <Button onClick={() => void apply()} loading={applying} className="!py-2 !px-4"><CheckCircle2 className="w-4 h-4" /> 应用到项目</Button>
          </div>
          {plan.summary && <p className="text-xs text-text-secondary bg-bg-elevated/40 rounded-lg p-2.5">{plan.summary}</p>}

          <div className="space-y-2">
            {plan.cases.map((c: any, i: number) => (
              <div key={i} className="rounded-lg border border-border/60 p-3 space-y-1.5">
                <div className="flex items-center gap-2 text-xs">
                  <span className={`font-bold ${LEVEL_COLOR[c.level] || "text-text-tertiary"}`}>{c.level}</span>
                  <span className="font-medium">{c.name}</span>
                  {c.precondition && <span className="text-[10px] text-text-tertiary">前置：{c.precondition}</span>}
                  <span className="ml-auto text-[10px] text-text-tertiary">{c.stepCount} 步</span>
                  {!c.valid && <span className="text-[10px] text-danger">含非法步骤</span>}
                </div>
                <div className="space-y-0.5">
                  {c.steps.map((s: any, j: number) => (
                    <div key={j} className="flex items-center gap-2 text-[11px]">
                      {c.valid ? <CheckCircle2 className="w-3 h-3 text-success shrink-0" /> : <XCircle className="w-3 h-3 text-warning shrink-0" />}
                      <span className="font-mono text-accent w-24 shrink-0">{s.action}</span>
                      {s.locatorValue && <span className="font-mono text-text-tertiary truncate flex-1" title={`${s.locatorStrategy}=${s.locatorValue}`}>{s.locatorStrategy}={s.locatorValue}</span>}
                      {s.text && <span className="font-mono text-text-secondary truncate">“{s.text}”</span>}
                      <span className="text-text-secondary truncate">{s.description}</span>
                      {s.expectedResult && <span className="text-text-tertiary truncate">→ {s.expectedResult}</span>}
                    </div>
                  ))}
                </div>
                {c.invalidReason && <div className="text-[10px] text-warning">⚠ {c.invalidReason}（该用例落地时会被跳过）</div>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
