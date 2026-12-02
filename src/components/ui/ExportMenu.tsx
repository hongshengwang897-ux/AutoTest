import { useState } from "react";
import { Download, ChevronDown } from "lucide-react";
import { wharttestService } from "@/api/services";
import { toast } from "@/components/ui/Toast";

/** WHartTest 导出格式（5 种） */
export const EXPORT_FORMATS = [
  { value: "json", label: "OpenAPI (JSON)", filename: "openapi.json" },
  { value: "yaml", label: "OpenAPI (YAML)", filename: "openapi.yaml" },
  { value: "apifox", label: "Apifox", filename: "apifox.json" },
  { value: "apipost", label: "Apipost", filename: "apipost.json" },
  { value: "yapi", label: "YApi", filename: "yapi.json" },
] as const;

/** 接口文档导出下拉按钮 */
export default function ExportMenu({ projectId, onExported }: { projectId: string; onExported?: () => void }) {
  const [open, setOpen] = useState(false);
  const [exporting, setExporting] = useState<string>("");

  const doExport = async (format: string, label: string) => {
    setOpen(false);
    setExporting(format);
    try {
      const res = await wharttestService.exportApiDocument(projectId, format);
      if (!res.ok || !res.blob) { toast.error(res.error || "导出接口文档失败"); return; }
      const url = URL.createObjectURL(res.blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = res.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success(`导出${label}成功`);
      onExported?.();
    } catch (err: any) {
      toast.error(err?.message || "导出接口文档失败");
    } finally {
      setExporting("");
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={!!exporting}
        className="inline-flex items-center gap-1.5 rounded-lg border border-border/60 bg-bg-elevated px-3 py-2 text-xs font-medium text-text-secondary transition-colors hover:text-text disabled:opacity-50"
      >
        {exporting ? <span className="animate-pulse">导出中…</span> : <><Download className="h-3.5 w-3.5" /> 导出文档 <ChevronDown className="h-3 w-3" /></>}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-full z-30 mt-1 w-44 overflow-hidden rounded-lg border border-border bg-bg-card py-1 shadow-lg">
            {EXPORT_FORMATS.map((f) => (
              <button
                key={f.value}
                onClick={() => void doExport(f.value, f.label)}
                className="block w-full px-3 py-1.5 text-left text-xs text-text-secondary transition-colors hover:bg-bg-elevated hover:text-text"
              >
                {f.label}
                <span className="ml-1.5 text-[10px] text-text-tertiary">{f.filename}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
