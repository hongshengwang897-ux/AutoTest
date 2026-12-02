import { useRef, useState } from "react";
import { Upload, X, FileJson } from "lucide-react";
import Modal from "@/components/ui/Modal";
import { Field, Select, Button, Switch } from "@/components/ui/Form";
import { toast } from "@/components/ui/Toast";

/** WHartTest 支持的导入格式（11 文件格式 + 2 文本格式） */
export const IMPORT_FORMATS = [
  { value: "swagger", label: "Swagger 文件", group: "file" },
  { value: "postman", label: "Postman", group: "file" },
  { value: "markdown", label: "Markdown", group: "file" },
  { value: "har", label: "HAR", group: "file" },
  { value: "insomnia", label: "Insomnia", group: "file" },
  { value: "apidoc", label: "ApiDoc", group: "file" },
  { value: "apifox", label: "Apifox", group: "file" },
  { value: "apipost", label: "Apipost", group: "file" },
  { value: "yapi", label: "YApi", group: "file" },
  { value: "apizza", label: "Apizza", group: "file" },
  { value: "eolink", label: "Eolink", group: "file" },
  { value: "swagger-url", label: "Swagger URL", group: "text" },
  { value: "curl", label: "cURL 命令", group: "text" },
] as const;

export type ImportFormat = (typeof IMPORT_FORMATS)[number]["value"];

interface ImportDialogProps {
  open: boolean;
  projectId: string;
  onClose: () => void;
  onImported: (result: { created: number; updated: number; modules: number; environments: number }) => void;
}

/**
 * 接口文档导入弹窗（WHartTest 模式）：
 * 导入格式下拉 → 文件拖放区 / 文本输入 → 「去除接口域名」「创建环境配置」开关 → 开始导入
 */
export default function ImportDialog({ open, projectId, onClose, onImported }: ImportDialogProps) {
  const [format, setFormat] = useState<ImportFormat>("swagger");
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [stripBaseUrl, setStripBaseUrl] = useState(true);
  const [createEnvironments, setCreateEnvironments] = useState(false);
  const [importing, setImporting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isTextMode = format === "swagger-url" || format === "curl";

  const reset = () => {
    setFile(null);
    setText("");
    setFormat("swagger");
    setStripBaseUrl(true);
    setCreateEnvironments(false);
    setDragging(false);
  };

  const close = () => { if (!importing) { reset(); onClose(); } };

  const pickFile = (f: File | null) => {
    if (!f) return;
    setFile(f);
    setText("");
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (f) pickFile(f);
  };

  const submit = async () => {
    if (isTextMode && !text.trim()) {
      toast.warning(format === "curl" ? "请输入 cURL 命令" : "请输入 Swagger URL");
      return;
    }
    if (!isTextMode && !file) {
      toast.warning("请先选择要导入的文件");
      return;
    }
    setImporting(true);
    try {
      let content = text;
      if (!isTextMode && file) {
        content = await file.text();
      }
      const res = await importApiDoc(projectId, format, content, stripBaseUrl, createEnvironments);
      if (!res.ok) { toast.error(res.error || "导入接口文档失败"); return; }
      const data = res.data;
      const parts = [`导入成功，新增${data.created_count}个`, `修改${data.updated_count}个`];
      if (data.skipped_count > 0) parts.push(`跳过${data.skipped_count}个`);
      if (data.created_environments?.length) parts.push(`创建环境${data.created_environments.length}个`);
      toast.success(parts.join("，"));
      onImported({
        created: data.created_count,
        updated: data.updated_count,
        modules: data.module_count,
        environments: data.created_environments?.length || 0,
      });
      reset();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "导入接口文档失败");
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal
      open={open}
      title="导入接口文档"
      onClose={close}
      width="max-w-[560px]"
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={importing}>取消</Button>
          <Button onClick={() => void submit()} loading={importing}>开始导入</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {/* 导入格式 */}
        <div className="flex items-center gap-3">
          <span className="w-20 shrink-0 text-xs font-medium text-text-secondary">导入格式</span>
          <div className="flex-1">
            <Select value={format} onChange={(e) => { setFormat(e.target.value as ImportFormat); setFile(null); setText(""); }}>
              <optgroup label="文件格式">
                {IMPORT_FORMATS.filter((f) => f.group === "file").map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
              </optgroup>
              <optgroup label="文本格式">
                {IMPORT_FORMATS.filter((f) => f.group === "text").map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
              </optgroup>
            </Select>
          </div>
        </div>

        {/* 文件区 或 文本区 */}
        {isTextMode ? (
          <Field label={format === "curl" ? "cURL 命令" : "Swagger URL"} hint={format === "curl" ? "粘贴一条完整的 cURL 命令" : "填写 OpenAPI/Swagger 文档地址"}>
            {format === "curl" ? (
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={8}
                placeholder="curl -X POST https://example.com/api/..."
                className="w-full rounded-lg border border-border/60 bg-bg-elevated px-3 py-2 font-mono text-xs text-text outline-none focus:border-accent"
              />
            ) : (
              <input
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="https://example.com/openapi.json"
                className="w-full rounded-lg border border-border/60 bg-bg-elevated px-3 py-2 text-xs text-text outline-none focus:border-accent"
              />
            )}
          </Field>
        ) : (
          <div>
            <div className="mb-1.5 text-xs font-medium text-text-secondary">导入文件</div>
            <div
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed px-4 py-6 transition-colors ${
                dragging ? "border-accent bg-accent/5" : file ? "border-accent/60 bg-accent/5" : "border-border hover:border-accent/60"
              }`}
            >
              {file ? (
                <>
                  <FileJson className="h-4 w-4 shrink-0 text-accent" />
                  <span className="truncate text-xs text-text" title={file.name}>{file.name}</span>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); setFile(null); }}
                    disabled={importing}
                    title="取消选择"
                    className="rounded p-0.5 text-text-tertiary hover:text-text"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4 shrink-0 text-text-tertiary" />
                  <span className="text-xs text-text-tertiary">点击选择或拖拽文件到此处导入</span>
                </>
              )}
            </div>
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              accept=".json,.yaml,.yml,.md,.har,.txt"
              onChange={(e) => { pickFile(e.target.files?.[0] || null); e.target.value = ""; }}
            />
          </div>
        )}

        {/* 去除接口域名 */}
        <div className="flex items-center justify-between rounded-lg border border-border/60 px-4 py-3">
          <div className="pr-3">
            <div className="text-xs font-medium text-text-secondary">去除接口域名</div>
            <div className="mt-0.5 text-[11px] text-text-tertiary">导入时去除接口域名只保留接口路径；关闭则导入完整地址</div>
          </div>
          <Switch checked={stripBaseUrl} onChange={setStripBaseUrl} disabled={importing} />
        </div>

        {/* 创建环境配置 */}
        <div className="flex items-center justify-between rounded-lg border border-border/60 px-4 py-3">
          <div className="pr-3">
            <div className="text-xs font-medium text-text-secondary">创建环境配置</div>
            <div className="mt-0.5 text-[11px] text-text-tertiary">开启后在环境管理创建对应环境（同一域名仅创建一次）</div>
          </div>
          <Switch checked={createEnvironments} onChange={setCreateEnvironments} disabled={importing} />
        </div>
      </div>
    </Modal>
  );
}

/** 调用导入服务（独立导出便于测试） */
async function importApiDoc(projectId: string, format: ImportFormat, content: string, stripBaseUrl: boolean, createEnvironments: boolean) {
  const { wharttestService } = await import("@/api/services");
  if (format === "swagger-url") {
    return wharttestService.importApiDocument({ projectId, sourceType: "swagger", sourceUrl: content, stripBaseUrl, createEnvironments });
  }
  return wharttestService.importApiDocument({ projectId, sourceType: format, content, stripBaseUrl, createEnvironments });
}
