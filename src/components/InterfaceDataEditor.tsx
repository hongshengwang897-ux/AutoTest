import { useMemo } from "react";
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
 * 归一化快照：兼容不同来源的形状差异。
 * - extract 兼容两种格式：数组 [{variable, path}]（手工编辑器历史）与对象 {变量: 路径}（探索生成/运行链 Object.entries 消费）——
 *   内部统一为编辑视图数组，**输出时保持输入的格式**（对象输入回写对象，避免破坏运行链依赖）
 * - 缺省/非法的数组字段兜底为 []，variables 兜底为 {}
 */
function normalizeSnapshot(raw: any): { snapshot: InterfaceData; extractWasObject: boolean } {
  const v: any = { ...emptyInterfaceData(), ...(raw || {}) };
  let extractWasObject = false;
  if (Array.isArray(v.extract)) {
    v.extract = v.extract.map((e: any) => ({ variable: String(e?.variable ?? ""), path: String(e?.path ?? "") }));
  } else if (v.extract && typeof v.extract === "object") {
    extractWasObject = true;
    v.extract = Object.entries(v.extract)
      .filter(([variable]) => variable !== "__draft__") // 草稿行不进入编辑视图计数之外——以原始顺序保留
      .map(([variable, path]) => ({ variable: variable === "__draft__" ? "" : variable, path: String(path ?? "") }));
  } else {
    v.extract = [];
  }
  for (const key of ["headers", "params", "pathParams", "validators", "setupHooks", "teardownHooks", "fileIds"] as const) {
    if (!Array.isArray(v[key])) v[key] = [];
  }
  if (!v.variables || typeof v.variables !== "object" || Array.isArray(v.variables)) v.variables = {};
  v.body = v.body ?? {};
  return { snapshot: v as InterfaceData, extractWasObject };
}

/** interface_data 快照编辑器：method/url/headers/params/body/extract/variables/validators/hooks */
export default function InterfaceDataEditor({ value, onChange }: EditorProps) {
  const { snapshot, extractWasObject } = useMemo(() => normalizeSnapshot(value), [value]);
  const patch = (p: Partial<InterfaceData>) => onChange({ ...snapshot, ...p });
  const extractRows = snapshot.extract;
  // 输出保持输入格式：对象输入回写对象（运行链 Object.entries(extract) 依赖对象形状），数组输入回写数组。
  // 对象格式下保留空 variable 行（草稿态）：否则「添加提取」的新空行会被 fromEntries 前置过滤立即吞掉，
  // 表现为「点了没反应」。空行仅在序列化时丢弃（对象键不允许空名）。
  const setExtractRows = (rows: Array<{ variable: string; path: string }>) => {
    if (!extractWasObject) {
      patch({ extract: rows } as any);
      return;
    }
    const draftKey = "__draft__";
    const named = rows.filter((r) => r.variable.trim());
    const draft = rows.filter((r) => !r.variable.trim() && (r.path.trim() || true)).slice(-1); // 最多保留一行草稿
    const obj: Record<string, string> = {};
    for (const r of named) obj[r.variable.trim()] = r.path;
    if (draft.length) obj[draftKey] = draft[0].path;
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
              <TextInput value={ex.variable} onChange={(e) => setExtractRows(extractRows.map((x, j) => j === i ? { ...x, variable: e.target.value } : x))} placeholder="变量名" className="!py-1.5" />
              <TextInput value={ex.path} onChange={(e) => setExtractRows(extractRows.map((x, j) => j === i ? { ...x, path: e.target.value } : x))} placeholder="JSON 路径如 data.token" className="font-mono !py-1.5" />
              <button onClick={() => setExtractRows(extractRows.filter((_, j) => j !== i))} className="p-1.5 text-text-tertiary hover:text-danger"><Trash2 className="w-3.5 h-3.5" /></button>
            </div>
          ))}
          <button onClick={() => setExtractRows([...extractRows, { variable: "", path: "" }])} className="flex items-center gap-1 text-[11px] text-text-tertiary hover:text-accent"><Plus className="w-3 h-3" /> 添加提取</button>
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
