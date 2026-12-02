import { Plus, Trash2 } from "lucide-react";
import type { InterfaceData } from "@/types/wharttest";

/** 提供完整空快照（与后端 interface_data 契约一致） */
export function emptyInterfaceData(): InterfaceData {
  return {
    method: "GET", url: "", headers: [], params: [], body: {},
    extract: [], variables: {}, validators: [], setupHooks: [], teardownHooks: [], fileIds: [],
  };
}

/** 校验快照：url 必填，validators 每项需含 eq 数组 */
export function validateInterfaceData(data: InterfaceData): { ok: boolean; error?: string } {
  if (!data.url?.trim()) return { ok: false, error: "URL 不能为空" };
  for (const v of data.validators || []) {
    if (!v || typeof v !== "object" || !Array.isArray((v as any).eq)) {
      return { ok: false, error: "validators 每项需为 { eq: [target, expected] }" };
    }
  }
  return { ok: true };
}

interface EditorProps {
  value: InterfaceData;
  onChange: (value: InterfaceData) => void;
}

function KeyValueRows({ rows, onChange }: { rows: Array<{ key: string; value: string; enabled?: boolean }>; onChange: (rows: any[]) => void }) {
  return (
    <div>
      {rows.map((row, i) => (
        <div key={i} className="flex gap-2 mb-1.5">
          <input type="checkbox" checked={row.enabled !== false} onChange={(e) => onChange(rows.map((r, j) => j === i ? { ...r, enabled: e.target.checked } : r))} className="accent-accent mt-1.5" />
          <input value={row.key} onChange={(e) => onChange(rows.map((r, j) => j === i ? { ...r, key: e.target.value } : r))} placeholder="名称" className="flex-1 bg-bg-elevated border border-border/60 rounded px-2 py-1.5 text-xs outline-none focus:border-accent" />
          <input value={row.value} onChange={(e) => onChange(rows.map((r, j) => j === i ? { ...r, value: e.target.value } : r))} placeholder="值" className="flex-1 bg-bg-elevated border border-border/60 rounded px-2 py-1.5 text-xs font-mono outline-none focus:border-accent" />
          <button onClick={() => onChange(rows.filter((_, j) => j !== i))} className="p-1.5 text-text-tertiary hover:text-danger"><Trash2 className="w-3.5 h-3.5" /></button>
        </div>
      ))}
      <button onClick={() => onChange([...rows, { key: "", value: "", enabled: true }])} className="flex items-center gap-1 text-[11px] text-text-tertiary hover:text-accent"><Plus className="w-3 h-3" /> 添加</button>
    </div>
  );
}

/** interface_data 快照编辑器：method/url/headers/params/body/extract/variables/validators/hooks */
export default function InterfaceDataEditor({ value, onChange }: EditorProps) {
  const patch = (p: Partial<InterfaceData>) => onChange({ ...value, ...p });
  const bodyText = typeof value.body === "string" ? value.body : value.body ? JSON.stringify(value.body, null, 2) : "";
  const varsText = JSON.stringify(value.variables || {}, null, 2);
  const hooksText = (hooks: string[]) => hooks.join("\n");

  return (
    <div className="space-y-3 text-xs">
      <div className="flex gap-2">
        <select value={value.method} onChange={(e) => patch({ method: e.target.value })} className="bg-bg-elevated border border-border/60 rounded px-2 py-1.5 outline-none focus:border-accent w-24">
          {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => <option key={m}>{m}</option>)}
        </select>
        <input value={value.url} onChange={(e) => patch({ url: e.target.value })} placeholder="请求 URL（相对路径需环境）" className="flex-1 bg-bg-elevated border border-border/60 rounded px-2 py-1.5 font-mono outline-none focus:border-accent" />
      </div>

      <details open className="rounded border border-border/60">
        <summary className="px-3 py-2 cursor-pointer text-text-secondary">Headers ({value.headers.length})</summary>
        <div className="px-3 pb-3"><KeyValueRows rows={value.headers} onChange={(rows) => patch({ headers: rows })} /></div>
      </details>
      <details className="rounded border border-border/60">
        <summary className="px-3 py-2 cursor-pointer text-text-secondary">Query Params ({value.params.length})</summary>
        <div className="px-3 pb-3"><KeyValueRows rows={value.params} onChange={(rows) => patch({ params: rows })} /></div>
      </details>
      <details className="rounded border border-border/60">
        <summary className="px-3 py-2 cursor-pointer text-text-secondary">Body（JSON）</summary>
        <div className="px-3 pb-3">
          <textarea value={bodyText} onChange={(e) => { try { patch({ body: JSON.parse(e.target.value || "{}") }); } catch { patch({ body: e.target.value }); } }} rows={4} className="w-full bg-bg-elevated border border-border/60 rounded px-2 py-1.5 font-mono outline-none focus:border-accent" />
        </div>
      </details>
      <details className="rounded border border-border/60">
        <summary className="px-3 py-2 cursor-pointer text-text-secondary">变量提取 ({value.extract.length})</summary>
        <div className="px-3 pb-3">
          {value.extract.map((ex, i) => (
            <div key={i} className="flex gap-2 mb-1.5">
              <input value={ex.variable} onChange={(e) => patch({ extract: value.extract.map((x, j) => j === i ? { ...x, variable: e.target.value } : x) })} placeholder="变量名" className="flex-1 bg-bg-elevated border border-border/60 rounded px-2 py-1.5 outline-none" />
              <input value={ex.path} onChange={(e) => patch({ extract: value.extract.map((x, j) => j === i ? { ...x, path: e.target.value } : x) })} placeholder="JSON 路径如 data.token" className="flex-1 bg-bg-elevated border border-border/60 rounded px-2 py-1.5 font-mono outline-none" />
              <button onClick={() => patch({ extract: value.extract.filter((_, j) => j !== i) })} className="p-1.5 text-text-tertiary hover:text-danger"><Trash2 className="w-3.5 h-3.5" /></button>
            </div>
          ))}
          <button onClick={() => patch({ extract: [...value.extract, { variable: "", path: "" }] })} className="flex items-center gap-1 text-[11px] text-text-tertiary hover:text-accent"><Plus className="w-3 h-3" /> 添加提取</button>
        </div>
      </details>
      <details className="rounded border border-border/60">
        <summary className="px-3 py-2 cursor-pointer text-text-secondary">断言 validators ({value.validators.length})</summary>
        <div className="px-3 pb-3">
          <textarea value={JSON.stringify(value.validators, null, 2)} onChange={(e) => { try { patch({ validators: JSON.parse(e.target.value || "[]") }); } catch { /* 保留旧值 */ } }} rows={4} className="w-full bg-bg-elevated border border-border/60 rounded px-2 py-1.5 font-mono outline-none focus:border-accent" />
          <p className="mt-1 text-[10px] text-text-tertiary">格式：[{"{"}"eq": ["status_code", 200]{"}"}] 或 [{"{"}"eq": ["data.id", 1]{"}"}]</p>
        </div>
      </details>
      <details className="rounded border border-border/60">
        <summary className="px-3 py-2 cursor-pointer text-text-secondary">变量 variables</summary>
        <div className="px-3 pb-3">
          <textarea value={varsText} onChange={(e) => { try { patch({ variables: JSON.parse(e.target.value || "{}") }); } catch { /* 保留旧值 */ } }} rows={3} className="w-full bg-bg-elevated border border-border/60 rounded px-2 py-1.5 font-mono outline-none focus:border-accent" />
        </div>
      </details>
      <div className="grid grid-cols-2 gap-3">
        <label className="block"><span className="block mb-1 text-text-secondary">前置脚本 setup_hooks（每行一条）</span>
          <textarea value={hooksText(value.setupHooks)} onChange={(e) => patch({ setupHooks: e.target.value.split("\n").filter(Boolean) })} rows={2} className="w-full bg-bg-elevated border border-border/60 rounded px-2 py-1.5 font-mono outline-none" />
        </label>
        <label className="block"><span className="block mb-1 text-text-secondary">后置脚本 teardown_hooks（每行一条）</span>
          <textarea value={hooksText(value.teardownHooks)} onChange={(e) => patch({ teardownHooks: e.target.value.split("\n").filter(Boolean) })} rows={2} className="w-full bg-bg-elevated border border-border/60 rounded px-2 py-1.5 font-mono outline-none" />
        </label>
      </div>
    </div>
  );
}
