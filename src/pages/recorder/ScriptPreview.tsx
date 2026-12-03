// ---- 脚本预览卡片：复制 / 导出 / 保存为用例 ----

import { CheckCircle, Code, Copy, Download, Save } from "lucide-react";

export function ScriptPreview({
  generatedScript, copied, stepsCount, onCopy, onExportFile, onOpenSaveDialog,
}: {
  generatedScript: string;
  copied: boolean;
  stepsCount: number;
  onCopy: () => void;
  onExportFile: () => void;
  onOpenSaveDialog: () => void;
}) {
  return (
    <div className="card p-4">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Code className="w-4 h-4 text-accent" />
          <h3 className="text-sm font-semibold">生成脚本</h3>
        </div>
        <div className="flex items-center gap-1">
          <button onClick={onCopy} className="btn-ghost p-1.5 text-text-tertiary" title="复制脚本">
            {copied ? <CheckCircle className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
          {stepsCount > 0 && (
            <>
              <button onClick={onExportFile} className="btn-ghost p-1.5 text-text-tertiary" title="导出文件">
                <Download className="w-3.5 h-3.5" />
              </button>
              <button onClick={onOpenSaveDialog} className="btn-ghost p-1.5 text-accent" title="保存为用例">
                <Save className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      <pre className="bg-bg-elevated rounded-lg p-4 text-xs text-text-secondary overflow-auto max-h-[500px] leading-relaxed font-mono">
        {generatedScript}
      </pre>
    </div>
  );
}
