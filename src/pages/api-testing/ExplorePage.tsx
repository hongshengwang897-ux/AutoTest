/**
 * 页签 9：AI 探索 — 对齐 WHartTest 探索功能
 * 文档（URL/粘贴）或项目既有接口 → LLM 设计探索计划（模块分组 + 场景用例 + 步骤）→ 预览确认 → 一键落地
 */
import { useState } from "react";
import { Sparkles, Loader2, CheckCircle2, XCircle, FolderTree, Wand2, X } from "lucide-react";
import { autotestService } from "@/api/services";
import { Field, TextInput, TextArea, Button, PageHeader } from "@/components/ui/Form";
import { toast } from "@/components/ui/Toast";
import KbDocPicker, { KB_INSERT_MAX_CHARS } from "@/components/KbDocPicker";
import SkillPicker, { type PickedSkill } from "@/components/SkillPicker";

const PRIORITY_COLOR: Record<string, string> = { P0: "text-danger", P1: "text-warning", P2: "text-accent", P3: "text-text-tertiary" };

export default function ExplorePage({ projectId }: { projectId: string }) {
  const [docUrl, setDocUrl] = useState("");
  const [docContent, setDocContent] = useState("");
  const [useExisting, setUseExisting] = useState(true);
  const [goal, setGoal] = useState("");
  const [importInterfaces, setImportInterfaces] = useState(false);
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

  // 从知识库引入接口文档（Swagger/OpenAPI 等）作为解析源——覆盖粘贴框内容
  const insertKbDoc = (title: string, content: string) => {
    const clipped = content.length > KB_INSERT_MAX_CHARS ? content.slice(0, KB_INSERT_MAX_CHARS) + "\n…（已截断）" : content;
    setDocContent(clipped);
    toast.success(`已引入「${title}」（${clipped.length} 字）；请确认其为 Swagger/OpenAPI 等可解析格式`);
  };

  const preview = async () => {    if (!docUrl.trim() && !docContent.trim() && !useExisting) { toast.warning("请提供接口文档，或允许探索项目已有接口"); return; }
    setPreviewing(true);
    setPlan(null);
    try {
      const res = await autotestService.explorePreview({
        projectId, docContent: docContent.trim() || undefined, docUrl: docUrl.trim() || undefined,
        goal: goal.trim() || undefined, useExisting, skillId: selectedSkillId || undefined,
      });
      if (!res.ok) { toast.error(res.error || "探索失败"); return; }
      setPlan(res.data);
      toast.success(`探索完成：${res.data.caseCount} 个用例 / ${res.data.stepCount} 个步骤`);
    } finally {
      setPreviewing(false);
    }
  };

  const apply = async () => {
    if (!plan) return;
    setApplying(true);
    try {
      const res = await autotestService.exploreApply({
        projectId, plan,
        docContent: docContent.trim() || undefined, docUrl: docUrl.trim() || undefined,
        importInterfaces, createEnvironments: true,
      });
      if (!res.ok) { toast.error(res.error || "落地失败"); return; }
      const parts = [`创建 ${res.data.caseCount} 个场景用例（${res.data.stepCount} 个步骤）`];
      if (res.data.modulesCreated?.length) parts.push(`新建模块：${res.data.modulesCreated.join("、")}`);
      if (res.data.interfacesImported) parts.push(`导入接口 ${res.data.interfacesImported.created} 新 / ${res.data.interfacesImported.updated} 更新`);
      toast.success(`已落地！${parts.join("；")}。可在「场景用例」页签查看`);
      setPlan(null);
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="h-full overflow-auto space-y-3">
      <PageHeader title="AI 探索" count={plan?.caseCount ?? 0} />

      <div className="rounded-lg border border-border/60 bg-bg-card p-4 space-y-3 shrink-0">
        <div className="flex items-center gap-2 text-sm font-semibold"><Sparkles className="h-4 w-4 text-accent" />探索来源</div>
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
        <div className="grid grid-cols-2 gap-3">
          <Field label="Swagger / OpenAPI 地址（可选）" hint="后端自动拉取，支持 Swagger/OpenAPI/Postman/HAR/Insomnia/apiDoc JSON">
            <TextInput value={docUrl} onChange={(e) => setDocUrl(e.target.value)} placeholder="https://…/v3/api-docs" className="font-mono" />
          </Field>
          <Field label="探索目标（可选）" hint="如：重点覆盖登录鉴权与订单创建的异常流">
            <TextInput value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="留空则按接口清单自由设计" />
          </Field>
        </div>
        <Field label="或粘贴接口文档内容（可选，支持从知识库引入）">
          <div className="space-y-1.5">
            <div className="flex justify-end"><KbDocPicker projectId={projectId} onInsert={insertKbDoc} /></div>
            <TextArea value={docContent} onChange={(e) => setDocContent(e.target.value)} rows={5} placeholder='粘贴 Swagger/OpenAPI/Postman 等导出 JSON，或点右上角从知识库引入…' className="font-mono" />
          </div>
        </Field>
        <div className="flex items-center gap-5 flex-wrap text-xs">
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" className="w-3.5 h-3.5 accent-accent" checked={useExisting} onChange={(e) => setUseExisting(e.target.checked)} />
            无文档时探索项目已有接口
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" className="w-3.5 h-3.5 accent-accent" checked={importInterfaces} onChange={(e) => setImportInterfaces(e.target.checked)} />
            落地时同时导入文档接口定义（自动创建模块与环境）
          </label>
          <span className="flex-1" />
          <Button onClick={() => void preview()} loading={previewing} className="!py-2 !px-4">
            {previewing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />} {previewing ? "探索中…" : "开始探索"}
          </Button>
        </div>
        <p className="text-[11px] text-text-tertiary">需要先在「AI 能力 → LLM 配置」启用模型。探索计划不会直接落库，预览确认后一键应用。</p>
      </div>

      {plan && (
        <div className="rounded-lg border border-border/60 bg-bg-card p-4 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold"><FolderTree className="w-4 h-4 text-accent" />探索计划
              <span className="text-xs font-normal text-text-tertiary">{plan.caseCount} 用例 / {plan.stepCount} 步骤 · 来源：{plan.source?.freeform ? "自由格式文档（LLM 自行补全请求）" : plan.source?.fromDoc ? `文档（${plan.source.sourceType}）` : "项目已有接口"}</span>
            </div>
            <Button onClick={() => void apply()} loading={applying} className="!py-2 !px-4"><CheckCircle2 className="w-4 h-4" /> 应用到项目</Button>
          </div>
          {plan.summary && <p className="text-xs text-text-secondary bg-bg-elevated/40 rounded-lg p-2.5">{plan.summary}</p>}
          {plan.suggestedModules?.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-text-tertiary">建议分组：</span>
              {plan.suggestedModules.map((m: string) => <span key={m} className="rounded bg-accent/10 text-accent px-2 py-0.5 text-[11px]">{m}</span>)}
            </div>
          )}
          <div className="space-y-2">
            {plan.cases.map((c: any, i: number) => (
              <div key={i} className="rounded-lg border border-border/60 p-3 space-y-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className={`font-bold ${PRIORITY_COLOR[c.priority] || "text-text-tertiary"}`}>{c.priority}</span>
                  <span className="font-medium">{c.name}</span>
                  {c.module && <span className="rounded bg-bg-elevated px-1.5 py-0.5 text-[10px] text-text-tertiary">{c.module}</span>}
                  <span className="ml-auto text-[10px] text-text-tertiary">{c.stepCount} 步骤</span>
                </div>
                <div className="space-y-1">
                  {c.steps.map((s: any, j: number) => (
                    <div key={j} className="flex items-center gap-2 text-[11px]">
                      {s.refMatched ? <CheckCircle2 className="w-3 h-3 text-success shrink-0" /> : <span className="shrink-0" title="清单外补充请求"><XCircle className="w-3 h-3 text-warning" /></span>}
                      <span className="font-mono text-accent truncate flex-1" title={s.interfaceData?.url}>{s.name}</span>
                      <span className="text-text-tertiary shrink-0">{s.interfaceData?.validators?.length || 0} 断言{Object.keys(s.interfaceData?.extract || {}).length ? ` · ${Object.keys(s.interfaceData.extract).length} 提取` : ""}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
