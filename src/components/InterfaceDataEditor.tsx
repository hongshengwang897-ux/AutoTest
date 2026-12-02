import { Plus, Trash2 } from "lucide-react";
import type { InterfaceData } from "@/types/wharttest";
import { TextInput, TextArea, Select } from "@/components/ui/Form";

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
          <input type="checkbox" checked={row.enabled !== false} onChange={(e) => onChange(rows.map((r, j) => j === i ? { ...r, enabled: e.target.checked } : r))} className="accent-accent mt-2" />
          <TextInput value={row.key} onChange={(e) => onChange(rows.map((r, j) => j === i ? { ...r, key: e.target.value } : r))} placeholder="名称" className="!py-1.5" />
          <TextInput value={row.value} onChange={(e) => onChange(rows.map((r, j) => j === i ? { ...r, value: e.target.value } : r))} placeholder="值" className="font-mono !py-1.5" />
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
        <Select value={value.method} onChange={(e) => patch({ method: e.target.value })} className="w-24 !py-1.5">
          {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => <option key={m}>{m}</option>)}
        </Select>
        <TextInput value={value.url} onChange={(e) => patch({ url: e.target.value })} placeholder="请求 URL（相对路径需环境）" className="font-mono !py-1.5" />
      </div>

      <details open className="rounded-lg border border-border/60">
        <summary className="px-3 py-2 cursor-pointer text-text-secondary">Headers ({value.headers.length})</summary>
        <div className="px-3 pb-3"><KeyValueRows rows={value.headers} onChange={(rows) => patch({ headers: rows })} /></div>
      </details>
      <details className="rounded-lg border border-border/60">
        <summary className="px-3 py-2 cursor-pointer text-text-secondary">Query Params ({value.params.length})</summary>
        <div className="px-3 pb-3"><KeyValueRows rows={value.params} onChange={(rows) => patch({ params: rows })} /></div>
      </details>
      <details className="rounded-lg border border-border/60">
        <summary className="px-3 py-2 cursor-pointer text-text-secondary">Body（JSON）</summary>
        <div className="px-3 pb-3">
          <TextArea value={bodyText} onChange={(e) => { try { patch({ body: JSON.parse(e.target.value || "{}") }); } catch { patch({ body: e.target.value }); } }} rows={4} />
        </div>
      </details>
      <details className="rounded-lg border border-border/60">
        <summary className="px-3 py-2 cursor-pointer text-text-secondary">变量提取 ({value.extract.length})</summary>
        <div className="px-3 pb-3">
          {value.extract.map((ex, i) => (
            <div key={i} className="flex gap-2 mb-1.5">
              <TextInput value={ex.variable} onChange={(e) => patch({ extract: value.extract.map((x, j) => j === i ? { ...x, variable: e.target.value } : x) })} placeholder="变量名" className="!py-1.5" />
              <TextInput value={ex.path} onChange={(e) => patch({ extract: value.extract.map((x, j) => j === i ? { ...x, path: e.target.value } : x) })} placeholder="JSON 路径如 data.token" className="font-mono !py-1.5" />
              <button onClick={() => patch({ extract: value.extract.filter((_, j) => j !== i) })} className="p-1.5 text-text-tertiary hover:text-danger"><Trash2 className="w-3.5 h-3.5" /></button>
            </div>
          ))}
          <button onClick={() => patch({ extract: [...value.extract, { variable: "", path: "" }] })} className="flex items-center gap-1 text-[11px] text-text-tertiary hover:text-accent"><Plus className="w-3 h-3" /> 添加提取</button>
        </div>
      </details>
      <details className="rounded-lg border border-border/60">
        <summary className="px-3 py-2 cursor-pointer text-text-secondary">断言 validators ({value.validators.length})</summary>
        <div className="px-3 pb-3">
          <TextArea value={JSON.stringify(value.validators, null, 2)} onChange={(e) => { try { patch({ validators: JSON.parse(e.target.value || "[]") }); } catch { /* 保留旧值 */ } }} rows={4} />
          <p className="mt-1 text-[10px] text-text-tertiary">格式：[{"{"}"eq": ["status_code", 200]{"}"}] 或 [{"{"}"eq": ["data.id", 1]{"}"}]</p>
        </div>
      </details>
      <details className="rounded-lg border border-border/60">
        <summary className="px-3 py-2 cursor-pointer text-text-secondary">变量 variables</summary>
        <div className="px-3 pb-3">
          <TextArea value={varsText} onChange={(e) => { try { patch({ variables: JSON.parse(e.target.value || "{}") }); } catch { /* 保留旧值 */ } }} rows={3} />
        </div>
      </details>
      <div className="grid grid-cols-2 gap-3">
        <label className="block"><span className="block mb-1 text-text-secondary">前置脚本 setup_hooks（每行一条）</span>
          <TextArea value={hooksText(value.setupHooks)} onChange={(e) => patch({ setupHooks: e.target.value.split("\n").filter(Boolean) })} rows={2} />
        </label>
        <label className="block"><span className="block mb-1 text-text-secondary">后置脚本 teardown_hooks（每行一条）</span>
          <TextArea value={hooksText(value.teardownHooks)} onChange={(e) => patch({ teardownHooks: e.target.value.split("\n").filter(Boolean) })} rows={2} />
        </label>
      </div>
    </div>
  );
}
