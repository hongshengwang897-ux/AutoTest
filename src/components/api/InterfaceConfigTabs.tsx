import { useState } from "react";
import { Plus, Trash2, GripVertical } from "lucide-react";
import { TextInput, TextArea, Select } from "@/components/ui/Form";

export interface KeyValueItem {
  id?: string;
  key: string;
  value: string;
  enabled?: boolean;
}

/** 接口级变量编辑器（变量名 → 值，执行时注入 variables 作用域） */
export function VariablesEditor({
  variables, onChange,
}: {
  variables: Record<string, string>;
  onChange: (variables: Record<string, string>) => void;
}) {
  const entries = Object.entries(variables || {});
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  return (
    <div className="p-4 space-y-3">
      {entries.length > 0 && (
        <div className="grid grid-cols-[1fr_1fr_28px] gap-2 mb-1.5 text-[11px] text-text-tertiary">
          <span>变量名</span>
          <span>变量值</span>
          <span />
        </div>
      )}
      {entries.map(([key, val]) => (
        <div key={key} className="grid grid-cols-[1fr_1fr_28px] gap-2 items-center">
          <TextInput value={key} onChange={(e) => { const next = { ...variables }; delete next[key]; next[e.target.value] = val; onChange(next); }} className="font-mono" />
          <TextInput value={String(val)} onChange={(e) => onChange({ ...variables, [key]: e.target.value })} className="font-mono" />
          <button onClick={() => { const next = { ...variables }; delete next[key]; onChange(next); }} className="p-1 text-text-tertiary hover:text-danger">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
      <div className="flex gap-2 items-center">
        <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="变量名" className="flex-1 font-mono" />
        <TextInput value={value} onChange={(e) => setValue(e.target.value)} placeholder="变量值" className="flex-1 font-mono" />
        <button
          onClick={() => { if (name.trim()) { onChange({ ...variables, [name.trim()]: value }); setName(""); setValue(""); } }}
          className="shrink-0 rounded-md bg-bg-elevated border border-border/60 px-2.5 py-1.5 text-[11px] text-text-secondary hover:text-text"
        >
          添加
        </button>
      </div>
      {entries.length === 0 && <div className="py-4 text-center text-[11px] text-text-tertiary">暂无接口变量</div>}
    </div>
  );
}

/** 键值行编辑器（Headers / Params / Path Params 通用） */
export function KeyValueEditor({
  items, onChange, keyPlaceholder = "名称", valuePlaceholder = "值",
}: {
  items: KeyValueItem[];
  onChange: (items: KeyValueItem[]) => void;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
}) {
  const rows = Array.isArray(items) ? items : [];
  const update = (index: number, patch: Partial<KeyValueItem>) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  return (
    <div className="p-4">
      {/* 5 列：拖拽点 | 启用 | 参数名 | 值 | 删除（行内含 enabled checkbox，网格必须 5 列对齐） */}
      {rows.length > 0 && (
        <div className="grid grid-cols-[24px_24px_1fr_1fr_28px] gap-2 mb-1.5 text-[11px] text-text-tertiary">
          <span />
          <span>启用</span>
          <span>{keyPlaceholder}</span>
          <span>{valuePlaceholder}</span>
          <span />
        </div>
      )}
      {rows.map((row, index) => (
        <div key={row.id || index} className="grid grid-cols-[24px_24px_1fr_1fr_28px] gap-2 items-center mb-1.5">
          <span className="flex items-center justify-center text-text-tertiary/60"><GripVertical className="w-3.5 h-3.5" /></span>
          <input
            type="checkbox"
            checked={row.enabled !== false}
            onChange={(e) => update(index, { enabled: e.target.checked })}
            className="accent-accent"
            title="是否启用"
          />
          <TextInput value={row.key} onChange={(e) => update(index, { key: e.target.value })} placeholder={keyPlaceholder} />
          <TextInput value={row.value} onChange={(e) => update(index, { value: e.target.value })} placeholder={valuePlaceholder} className="font-mono" />
          <button onClick={() => onChange(rows.filter((_, i) => i !== index))} className="p-1 text-text-tertiary hover:text-danger" title="删除">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
      <button
        onClick={() => onChange([...rows, { id: `kv-${Date.now()}-${rows.length}`, key: "", value: "", enabled: true }])}
        className="mt-1 flex items-center gap-1 text-[11px] text-text-tertiary hover:text-accent"
      >
        <Plus className="w-3 h-3" /> 添加一行
      </button>
      {rows.length === 0 && <div className="py-6 text-center text-[11px] text-text-tertiary">暂无配置项</div>}
    </div>
  );
}

/** Body 编辑器（none / json / text / form） */
export function BodyEditor({
  body, onChange,
}: {
  body: { type: string; content: any };
  onChange: (body: { type: string; content: any }) => void;
}) {
  const [raw, setRaw] = useState(() =>
    typeof body?.content === "string" ? body.content : body?.content ? JSON.stringify(body.content, null, 2) : ""
  );
  const type = body?.type || "none";

  const switchType = (next: string) => {
    onChange({ type: next, content: next === "none" ? null : next === "form" ? [] : raw });
  };

  return (
    <div className="p-4 space-y-3">
      <div className="flex gap-1.5">
        {["none", "json", "text", "form"].map((t) => (
          <button
            key={t}
            onClick={() => switchType(t)}
            className={`rounded-md px-2.5 py-1 text-[11px] transition-colors ${
              type === t ? "bg-accent/10 text-accent font-medium" : "bg-bg-elevated text-text-tertiary hover:text-text"
            }`}
          >
            {t.toUpperCase()}
          </button>
        ))}
      </div>
      {type === "none" && <div className="py-8 text-center text-[11px] text-text-tertiary">该接口无请求体</div>}
      {(type === "json" || type === "text") && (
        <TextArea
          value={raw}
          onChange={(e) => { setRaw(e.target.value); onChange({ type, content: e.target.value }); }}
          rows={12}
          placeholder={type === "json" ? '{\n  "key": "value"\n}' : "纯文本请求体"}
        />
      )}
      {type === "form" && (
        <div className="space-y-1.5">
          {((body.content as KeyValueItem[]) || []).map((row, index, arr) => (
            <div key={index} className="flex gap-2">
              <TextInput
                value={row.key}
                onChange={(e) => {
                  const next = [...arr]; next[index] = { ...row, key: e.target.value };
                  onChange({ type, content: next });
                }}
                placeholder="字段名"
              />
              <TextInput
                value={row.value}
                onChange={(e) => {
                  const next = [...arr]; next[index] = { ...row, value: e.target.value };
                  onChange({ type, content: next });
                }}
                placeholder="值"
                className="font-mono"
              />
              <button onClick={() => onChange({ type, content: arr.filter((_, i) => i !== index) })} className="p-1 text-text-tertiary hover:text-danger">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          <button
            onClick={() => onChange({ type, content: [...((body.content as KeyValueItem[]) || []), { key: "", value: "" }] })}
            className="flex items-center gap-1 text-[11px] text-text-tertiary hover:text-accent"
          >
            <Plus className="w-3 h-3" /> 添加字段
          </button>
        </div>
      )}
    </div>
  );
}

/** 断言编辑器（validators：{eq:[target,expected]}） */
export function AssertEditor({
  validators, onChange,
}: {
  validators: Array<Record<string, any>>;
  onChange: (validators: Array<Record<string, any>>) => void;
}) {
  const rows = Array.isArray(validators) ? validators : [];
  const update = (index: number, target: string, expected: string) => {
    const next = rows.map((row, i) => (i === index ? { ...row, eq: [target, expected] } : row));
    onChange(next);
  };
  const targetOf = (row: any) => (Array.isArray(row?.eq) ? String(row.eq[0] ?? "") : "");
  const expectedOf = (row: any) => (Array.isArray(row?.eq) ? String(row.eq[1] ?? "") : "");

  return (
    <div className="p-4">
      {rows.length > 0 && (
        <div className="grid grid-cols-[1fr_1fr_28px] gap-2 mb-1.5 text-[11px] text-text-tertiary">
          <span>校验字段（status_code / data.id）</span>
          <span>期望值</span>
          <span />
        </div>
      )}
      {rows.map((row, index) => (
        <div key={index} className="grid grid-cols-[1fr_1fr_28px] gap-2 mb-1.5 items-center">
          <TextInput value={targetOf(row)} onChange={(e) => update(index, e.target.value, expectedOf(row))} placeholder="status_code" className="font-mono" />
          <TextInput value={expectedOf(row)} onChange={(e) => update(index, targetOf(row), e.target.value)} placeholder="200" className="font-mono" />
          <button onClick={() => onChange(rows.filter((_, i) => i !== index))} className="p-1 text-text-tertiary hover:text-danger">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
      <button onClick={() => onChange([...rows, { eq: ["status_code", "200"] }])} className="mt-1 flex items-center gap-1 text-[11px] text-text-tertiary hover:text-accent">
        <Plus className="w-3 h-3" /> 添加断言
      </button>
      {rows.length === 0 && <div className="py-6 text-center text-[11px] text-text-tertiary">暂无断言</div>}
    </div>
  );
}

/** 前后置脚本编辑器（setup_hooks / teardown_hooks） */
export function HooksEditor({
  hooks, onChange, kind,
}: {
  hooks: string[];
  onChange: (hooks: string[]) => void;
  kind: "setup" | "teardown";
}) {
  const rows = Array.isArray(hooks) ? hooks : [];
  const [draft, setDraft] = useState("");

  return (
    <div className="p-4 space-y-3">
      <div className="text-[11px] text-text-tertiary">
        {kind === "setup" ? "前置脚本：在请求发送前执行" : "后置脚本：在响应返回后执行"}
      </div>
      {rows.map((hook, index) => (
        <div key={index} className="flex gap-2 items-start">
          <TextArea value={hook} onChange={(e) => onChange(rows.map((h, i) => (i === index ? e.target.value : h)))} rows={2} className="flex-1" placeholder={kind === "setup" ? "extract token from login" : "cleanup created data"} />
          <button onClick={() => onChange(rows.filter((_, i) => i !== index))} className="p-1 text-text-tertiary hover:text-danger">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
      <div className="flex gap-2 items-start">
        <TextArea value={draft} onChange={(e) => setDraft(e.target.value)} rows={2} className="flex-1" placeholder="粘贴脚本后点击添加" />
        <button
          onClick={() => { if (draft.trim()) { onChange([...rows, draft.trim()]); setDraft(""); } }}
          className="shrink-0 rounded-md bg-bg-elevated border border-border/60 px-2.5 py-1.5 text-[11px] text-text-secondary hover:text-text"
        >
          添加
        </button>
      </div>
      {rows.length === 0 && !draft && <div className="py-4 text-center text-[11px] text-text-tertiary">暂无脚本</div>}
    </div>
  );
}

/** 变量提取编辑器（extract：{变量名: JSON路径}） */
export function ExtractEditor({
  extract, extractMeta = {}, onChange, onMetaChange,
}: {
  extract: Record<string, string>;
  extractMeta?: Record<string, { source?: "response" | "request"; [k: string]: any }>;
  onChange: (extract: Record<string, string>) => void;
  onMetaChange?: (meta: Record<string, { source?: "response" | "request"; [k: string]: any }>) => void;
}) {
  const entries = Object.entries(extract || {});
  const [name, setName] = useState("");
  const [path, setPath] = useState("");

  const setSource = (key: string, source: "response" | "request") => {
    onMetaChange?.({ ...(extractMeta || {}), [key]: { ...(extractMeta?.[key] || {}), source } });
  };
  const removeEntry = (key: string) => {
    const next = { ...extract }; delete next[key]; onChange(next);
    if (onMetaChange) { const meta = { ...(extractMeta || {}) }; delete meta[key]; onMetaChange(meta); }
  };

  return (
    <div className="p-4 space-y-3">
      {entries.length > 0 && (
        <div className="grid grid-cols-[1fr_1fr_110px_28px] gap-2 mb-1.5 text-[11px] text-text-tertiary">
          <span>变量名</span>
          <span>JSON 路径</span>
          <span>来源</span>
          <span />
        </div>
      )}
      {entries.map(([key, value]) => (
        <div key={key} className="grid grid-cols-[1fr_1fr_110px_28px] gap-2 items-center">
          <TextInput value={key} onChange={(e) => { const next = { ...extract }; delete next[key]; next[e.target.value] = value; onChange(next); }} className="font-mono" />
          <TextInput value={String(value)} onChange={(e) => onChange({ ...extract, [key]: e.target.value })} className="font-mono" placeholder="data.token" />
          <Select
            value={extractMeta?.[key]?.source || "response"}
            onChange={(e) => setSource(key, e.target.value as "response" | "request")}
            className="font-mono"
          >
            <option value="response">response</option>
            <option value="request">request</option>
          </Select>
          <button onClick={() => removeEntry(key)} className="p-1 text-text-tertiary hover:text-danger">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
      <div className="flex gap-2 items-center">
        <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="变量名" className="flex-1 font-mono" />
        <TextInput value={path} onChange={(e) => setPath(e.target.value)} placeholder="data.token" className="flex-1 font-mono" />
        <button
          onClick={() => { if (name.trim()) { onChange({ ...extract, [name.trim()]: path.trim() }); setName(""); setPath(""); } }}
          className="shrink-0 rounded-md bg-bg-elevated border border-border/60 px-2.5 py-1.5 text-[11px] text-text-secondary hover:text-text"
        >
          添加
        </button>
      </div>
      {entries.length === 0 && <div className="py-4 text-center text-[11px] text-text-tertiary">暂无提取规则</div>}
    </div>
  );
}
