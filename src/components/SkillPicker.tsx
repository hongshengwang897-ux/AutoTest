/**
 * SkillPicker — 选择 Skill 注入 AI 探索提示词
 *
 * 列出项目可用的 Skill（含内容预览），选中后回调 onPick；
 * 仅内容型 Skill（skill_content 非空）可被选中，脚本型 Skill 提示不可注入。
 */
import { useEffect, useState } from "react";
import { ChevronDown, Loader2, Sparkles } from "lucide-react";
import { skillService } from "@/api/services";
import { toast } from "@/components/ui/Toast";
import Modal from "@/components/ui/Modal";
import type { Skill } from "@/types/p3";

export interface PickedSkill { id: string; name: string; description: string }

export default function SkillPicker({ projectId, onPick, disabled }: {
  projectId: string;
  onPick: (skill: PickedSkill) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Skill[]>([]);
  const [loading, setLoading] = useState(false);

  const openModal = async () => {
    setOpen(true);
    setLoading(true);
    const res = await skillService.list(projectId);
    setLoading(false);
    if (!res.ok) { toast.error(res.error || "加载 Skill 列表失败"); return; }
    setItems(res.data.items || []);
  };

  useEffect(() => {
    if (!open) return;
    // 打开时刷新一次列表，保证看到最新 Skill
    void (async () => {
      const res = await skillService.list(projectId);
      if (res.ok) setItems(res.data.items || []);
    })();
  }, [open, projectId]);

  const pick = (s: Skill) => {
    if (!String(s.skillContent || "").trim()) {
      toast.warning(`「${s.name}」没有可注入的技能内容（脚本型 Skill，仅支持执行）`);
      return;
    }
    onPick({ id: s.id, name: s.name, description: s.description });
    setOpen(false);
  };

  return (
    <>
      <button type="button" onClick={() => void openModal()} disabled={disabled}
        className="inline-flex h-7 items-center gap-1 rounded border border-border/60 bg-bg-elevated px-2 text-[11px] text-text-secondary transition-colors hover:border-accent/60 hover:text-accent disabled:opacity-40"
        title="选择一个 Skill，把它的指令注入探索提示词">
        <Sparkles className="h-3 w-3" /> 选择 Skill
      </button>

      <Modal open={open} title="选择 Skill 注入探索提示词" onClose={() => setOpen(false)} width="max-w-2xl">
        <div className="space-y-2">
          {loading && <div className="flex items-center justify-center py-8 text-xs text-text-tertiary"><Loader2 className="mr-2 h-4 w-4 animate-spin" />加载中...</div>}
          {!loading && items.length === 0 && <div className="py-8 text-center text-xs text-text-tertiary">暂无可用 Skill（可在「AI 能力 → Skill 管理」创建）</div>}
          {!loading && items.map((s) => {
            const hasContent = String(s.skillContent || "").trim().length > 0;
            return (
              <button key={s.id} type="button" onClick={() => pick(s)} disabled={!hasContent}
                className={`block w-full rounded-lg border border-border/60 p-3 text-left transition-colors ${hasContent ? "hover:border-accent/60 hover:bg-accent/5" : "opacity-50"}`}>
                <div className="flex items-center gap-2">
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent" />
                  <span className="truncate text-sm font-medium text-text">{s.name}</span>
                  {!hasContent && <span className="shrink-0 rounded bg-bg-elevated px-1.5 py-0.5 text-[10px] text-text-tertiary">脚本型·不可注入</span>}
                  {hasContent && <span className="ml-auto shrink-0 text-[10px] text-text-tertiary">{String(s.skillContent).length} 字指令</span>}
                </div>
                {s.description && <div className="mt-1 line-clamp-2 text-[11px] text-text-tertiary">{s.description}</div>}
              </button>
            );
          })}
          {!loading && items.length > 0 && <p className="text-[11px] text-text-tertiary">选中后，该 Skill 的指令将注入探索提示词（内容超 6000 字自动截断）。</p>}
        </div>
      </Modal>
    </>
  );
}
