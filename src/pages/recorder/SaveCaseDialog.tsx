// ---- 保存用例对话框：名称 / 描述输入 + 保存成功态 ----

import { CheckCircle, Loader2, X } from "lucide-react";

export function SaveCaseDialog({
  caseName, caseDescription, saving, savedCaseId, stepsCount,
  onCaseNameChange, onCaseDescriptionChange, onClose, onSave, onGoToAutomation,
}: {
  caseName: string;
  caseDescription: string;
  saving: boolean;
  savedCaseId: string | null;
  stepsCount: number;
  onCaseNameChange: (value: string) => void;
  onCaseDescriptionChange: (value: string) => void;
  onClose: () => void;
  onSave: () => void;
  onGoToAutomation: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={onClose}>
      <div className="card p-6 w-full max-w-md mx-4 animate-scale-in" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-semibold text-lg">
            {savedCaseId ? "保存成功" : "保存为用例"}
          </h3>
          <button onClick={onClose} className="btn-ghost p-1">
            <X className="w-4 h-4" />
          </button>
        </div>

        {savedCaseId ? (
          <div className="text-center py-6">
            <CheckCircle className="w-12 h-12 text-success mx-auto mb-3" />
            <p className="text-sm text-text-secondary mb-4">用例已保存，可在 UI自动化测试 中查看和编辑</p>
            <div className="flex gap-2 justify-center">
              <button onClick={onGoToAutomation} className="btn-primary text-sm">
                前往 UI自动化
              </button>
              <button onClick={onClose} className="btn-secondary text-sm">
                继续录制
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="space-y-4">
              <div>
                <label className="text-xs text-text-tertiary mb-1 block">用例名称</label>
                <input
                  type="text"
                  value={caseName}
                  onChange={(e) => onCaseNameChange(e.target.value)}
                  placeholder="输入用例名称..."
                  className="w-full bg-bg-elevated rounded-lg px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-accent"
                  autoFocus
                />
              </div>
              <div>
                <label className="text-xs text-text-tertiary mb-1 block">描述（可选）</label>
                <textarea
                  value={caseDescription}
                  onChange={(e) => onCaseDescriptionChange(e.target.value)}
                  placeholder="描述这个测试用例..."
                  rows={3}
                  className="w-full bg-bg-elevated rounded-lg px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-accent resize-none"
                />
              </div>
              <div className="text-xs text-text-tertiary">
                将保存 {stepsCount} 个步骤的 Playwright 脚本
              </div>
            </div>
            <div className="flex gap-2 justify-end mt-4">
              <button onClick={onClose} className="btn-secondary text-sm">取消</button>
              <button onClick={onSave} disabled={saving || !caseName.trim()} className="btn-primary text-sm min-w-[80px]">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : "保存"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
