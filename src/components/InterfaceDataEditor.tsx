import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { InterfaceData } from "@/types/autotest";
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

/** 归一化任意来源快照的数组/对象字段为安全形状（不改变 extract 的外层格式语义，见组件内转换） */
function normalizeSnapshot(raw: any): InterfaceData {
  const v: any = { ...emptyInterfaceData(), ...(raw || {}) };
  for (const key of ["headers", "params", "pathParams", "validators", "setupHooks", "teardownHooks", "fileIds"] as const) {
    if (!Array.isArray(v[key])) v[key] = [];
  }
  if (!v.variables || typeof v.variables !== "object" || Array.isArray(v.variables)) v.variables = {};
  v.body = v.body ?? {};
  return v as InterfaceData;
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

/**
 * interface_data 快照编辑器：method/url/headers/params/body/extract/variables/validators/hooks
 *
 * extract 双格式兼容：输入可能是数组 [{variable,path}]（编辑器历史）或对象 {变量:路径}（探索生成/运行链 Object.entries 消费）。
 * 编辑期间统一用本地行数组状态（含空草稿行），变更即把**命名行**序列化回原格式回传；空草稿行不回写（对象键不允许空名），
 * 但始终保留在本地状态中——保证「添加提取」立即出行、输入不丢、不受 value 回流影响。
 */
export default function InterfaceDataEditor({ value, onChange }: EditorProps) {
  const snapshot = normalizeSnapshot(value);

  // extract 本地行状态：初始化自 value（双格式归一），此后编辑期间由本地驱动
  const [extractRows, setExtractRowsLocal] = useState<Array<{ variable: string; path: string }>>(() => {
    const raw = (value as any)?.extract;
    if (Array.isArray(raw)) return raw.map((e: any) => ({ variable: String(e?.variable ?? ""), path: String(e?.path ?? "") }));
    if (raw && typeof raw === "object") return Object.entries(raw).map(([variable, path]) => ({ variable, path: String(path ?? "") }));
    return [];
  });
  const extractWasObject = !Array.isArray((value as any)?.extract) && (value as any)?.extract && typeof (value as any)?.extract === "object";

  // 外部 value 显式换成另一个快照时（如切换编辑对象）重置本地行
  useEffect(() => {
    const raw = (value as any)?.extract;
    if (Array.isArray(raw)) setExtractRowsLocal(raw.map((e: any) => ({ variable: String(e?.variable ?? ""), path: String(e?.path ?? "") })));
    else if (raw && typeof raw === "object") setExtractRowsLocal(Object.entries(raw).map(([variable, path]) => ({ variable, path: String(path ?? "") })));
    else setExtractRowsLocal([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const patch = (p: Partial<InterfaceData>) => onChange({ ...snapshot, ...p });

  // extract 变更：本地立即更新（保草稿行），回传 value 时序列化回原格式（空草稿行丢弃）
  const setExtractRows = (updater: (rows: Array<{ variable: string; path: string }>) => Array<{ variable: string; path: string }>) => {
    const next = updater(extractRows);
    setExtractRowsLocal(next);
    const named = next.filter((r) => r.variable.trim());
    if (!extractWasObject) {
      patch({ extract: named } as any);
      return;
    }
    const obj: Record<string, string> = {};
    for (const r of named) obj[r.variable.trim()] = r.path;
    patch({ extract: obj } as any);
  };

  const bodyText = typeof snapshot.body === "string" ? snapshot.body : snapshot.body ? JSON.stringify(snapshot.body, null, 2) : "";
  const varsText = JSON.stringify(snapshot.variables || {}, null, 2);
  const hooksText = (hooks: string[]) => hooks.join("\n");

  return (
    <div className="space-y-3 text-xs">
      <div className="flex gap-2">
        <Select value={snapshot.method} onChange={(e) => patch({ method: e.target.value })} className="w-24 !py-1.5">
          {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => <option key={m}>{m}</option>)}
        </Select>
        <TextInput value={snapshot.url} onChange={(e) => patch({ url: e.target.value })} placeholder="请求 URL（相对路径需环境）" className="font-mono !py-1.5" />
      </div>

      <details open className="rounded-lg border border-border/60">
        <summary className="px-3 py-2 cursor-pointer text-text-secondary">Headers ({snapshot.headers.length})</summary>
        <div className="px-3 pb-3"><KeyValueRows rows={snapshot.headers} onChange={(rows) => patch({ headers: rows })} /></div>
      </details>
      <details className="rounded-lg border border-border/60">
        <summary className="px-3 py-2 cursor-pointer text-text-secondary">Query Params ({snapshot.params.length})</summary>
        <div className="px-3 pb-3"><KeyValueRows rows={snapshot.params} onChange={(rows) => patch({ params: rows })} /></div>
      </details>
      <details className="rounded-lg border border-border/60">
        <summary className="px-3 py-2 cursor-pointer text-text-secondary">Body（JSON）</summary>
        <div className="px-3 pb-3">
          <TextArea value={bodyText} onChange={(e) => { try { patch({ body: JSON.parse(e.target.value || "{}") }); } catch { patch({ body: e.target.value }); } }} rows={4} />
        </div>
      </details>
      <details className="rounded-lg border border-border/60">
        <summary className="px-3 py-2 cursor-pointer text-text-secondary">变量提取 ({extractRows.length})</summary>
        <div className="px-3 pb-3">
          {extractRows.map((ex, i) => (
            <div key={i} className="flex gap-2 mb-1.5">
              <TextInput value={ex.variable} onChange={(e) => setExtractRows((rows) => rows.map((x, j) => j === i ? { ...x, variable: e.target.value } : x))} placeholder="变量名" className="!py-1.5" />
              <TextInput value={ex.path} onChange={(e) => setExtractRows((rows) => rows.map((x, j) => j === i ? { ...x, path: e.target.value } : x))} placeholder="JSON 路径如 data.token" className="font-mono !py-1.5" />
              <button onClick={() => setExtractRows((rows) => rows.filter((_, j) => j !== i))} className="p-1.5 text-text-tertiary hover:text-danger"><Trash2 className="w-3.5 h-3.5" /></button>
            </div>
          ))}
          <button onClick={() => setExtractRows((rows) => [...rows, { variable: "", path: "" }])} className="flex items-center gap-1 text-[11px] text-text-tertiary hover:text-accent"><Plus className="w-3 h-3" /> 添加提取</button>
        </div>
      </details>
      <details className="rounded-lg border border-border/60">
        <summary className="px-3 py-2 cursor-pointer text-text-secondary">断言 validators ({snapshot.validators.length})</summary>
        <div className="px-3 pb-3">
          <TextArea value={JSON.stringify(snapshot.validators, null, 2)} onChange={(e) => { try { patch({ validators: JSON.parse(e.target.value || "[]") }); } catch { /* 保留旧值 */ } }} rows={4} />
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
          <TextArea value={hooksText(snapshot.setupHooks)} onChange={(e) => patch({ setupHooks: e.target.value.split("\n").filter(Boolean) })} rows={2} />
        </label>
        <label className="block"><span className="block mb-1 text-text-secondary">后置脚本 teardown_hooks（每行一条）</span>
          <TextArea value={hooksText(snapshot.teardownHooks)} onChange={(e) => patch({ teardownHooks: e.target.value.split("\n").filter(Boolean) })} rows={2} />
        </label>
      </div>
    </div>
  );
}
