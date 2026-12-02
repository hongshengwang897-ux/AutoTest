import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw } from "lucide-react";
import { wharttestService } from "@/api/services";
import { confirmAction } from "@/components/ConfirmDialog";
import type { LlmConfig, AiPrompt } from "@/types/wharttest";

const PROVIDER_OPTIONS = ["openai_compatible", "deepseek", "qwen", "ollama"].map((p) => ({ value: p, label: p }));
const PROMPT_TYPE_OPTIONS = ["general", "test_case_execution", "analysis"].map((t) => ({ value: t, label: t }));

interface FieldDef {
  key: string;
  label: string;
  type?: "text" | "textarea" | "number" | "checkbox" | "select" | "password";
  options?: { value: string; label: string }[];
  placeholder?: string;
}

const llmFields: FieldDef[] = [
  { key: "name", label: "名称", placeholder: "如 DeepSeek 主力" },
  { key: "provider", label: "供应商", type: "select", options: PROVIDER_OPTIONS },
  { key: "apiUrl", label: "API 地址", placeholder: "https://api.deepseek.com/v1" },
  { key: "apiKey", label: "API Key", type: "password" },
  { key: "model", label: "模型", placeholder: "deepseek-chat" },
  { key: "systemPrompt", label: "系统提示词", type: "textarea" },
  { key: "contextLimit", label: "上下文上限", type: "number" },
  { key: "enableStreaming", label: "流式输出", type: "checkbox" },
  { key: "isActive", label: "启用", type: "checkbox" },
];

const promptFields: FieldDef[] = [
  { key: "name", label: "名称" },
  { key: "type", label: "类型", type: "select", options: PROMPT_TYPE_OPTIONS },
  { key: "content", label: "内容", type: "textarea" },
  { key: "isActive", label: "启用", type: "checkbox" },
];

/** SP4：LLM 配置 + 提示词管理（两个页签） */
export default function AiConfigsPage({ projectId }: { projectId: string }) {
  const [tab, setTab] = useState<"llm" | "prompts">("llm");
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});
  const [message, setMessage] = useState("");
  const flash = (t: string) => { setMessage(t); setTimeout(() => setMessage(""), 2500); };

  const fields = tab === "llm" ? llmFields : promptFields;

  const load = useCallback(async () => {
    setLoading(true);
    const res = tab === "llm"
      ? await wharttestService.aiConfigs.list({ projectId })
      : await wharttestService.aiPrompts.list({ projectId });
    if (res.ok) setItems(res.data?.items || []);
    else flash(res.error || "加载失败");
    setLoading(false);
  }, [projectId, tab]);

  useEffect(() => { setEditing(null); setShowForm(false); void load(); }, [load]);

  const openNew = () => {
    setEditing(null);
    setForm(Object.fromEntries(fields.map((f) => [f.key, f.type === "checkbox" ? (f.key === "isActive" || f.key === "enableStreaming") : (f.key === "contextLimit" ? 8192 : "")])));
    setShowForm(true);
  };
  const openEdit = (row: any) => {
    setEditing(row);
    setForm(Object.fromEntries(fields.map((f) => [f.key, row[f.key] ?? (f.type === "checkbox" ? false : "")])));
    setShowForm(true);
  };
  const save = async () => {
    const payload = { ...form, projectId };
    const service = tab === "llm" ? wharttestService.aiConfigs : wharttestService.aiPrompts;
    const res = editing ? await service.update(editing.id, payload) : await service.create(payload);
    if (!res.ok) { flash(res.error || "保存失败"); return; }
    flash(editing ? "已更新" : "已创建");
    setShowForm(false);
    void load();
  };
  const remove = async (row: any) => {
    const label = tab === "llm" ? "LLM 配置" : "提示词";
    if (!await confirmAction({ title: `删除${label}？`, message: `即将删除“${row.name || row.id}”。`, confirmLabel: "确认删除" })) return;
    const service = tab === "llm" ? wharttestService.aiConfigs : wharttestService.aiPrompts;
    const res = await service.remove(row.id);
    if (!res.ok) { flash(res.error || "删除失败"); return; }
    flash("已删除");
    void load();
  };

  const columns = tab === "llm"
    ? [
        { key: "name", label: "名称" },
        { key: "provider", label: "供应商" },
        { key: "model", label: "模型" },
        { key: "apiUrl", label: "API 地址" },
        { key: "isActive", label: "启用", render: (r: LlmConfig) => (r.isActive ? "是" : "否") },
      ]
    : [
        { key: "name", label: "名称" },
        { key: "type", label: "类型" },
        { key: "content", label: "内容", render: (r: AiPrompt) => <span className="block max-w-md truncate">{r.content}</span> },
        { key: "isActive", label: "启用", render: (r: AiPrompt) => (r.isActive ? "是" : "否") },
      ];

  return (
    <div className="h-full flex flex-col">
      {message && <div className="fixed bottom-4 right-4 z-50 px-4 py-2 rounded border border-accent/40 bg-bg-card text-sm shadow-xl">{message}</div>}
      <nav className="flex gap-1 mb-3 shrink-0">
        {([["llm", "LLM 配置"], ["prompts", "提示词"]] as const).map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)} className={`px-3 py-1.5 rounded text-xs ${tab === k ? "bg-accent/15 text-accent" : "text-text-secondary hover:bg-bg-elevated"}`}>{label}</button>
        ))}
      </nav>

      <div className="flex items-center justify-between mb-3 shrink-0">
        <h2 className="text-sm font-semibold">{tab === "llm" ? "LLM 配置" : "提示词"} <span className="text-[10px] text-text-tertiary font-normal">({items.length})</span></h2>
        <div className="flex gap-2">
          <button onClick={() => void load()} className="btn-secondary !py-1.5 !px-2.5" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></button>
          <button onClick={openNew} className="btn-primary !py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 新建</button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-auto rounded-lg border border-border/60">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-bg-elevated/60 text-text-tertiary">
            <tr>{columns.map((c) => <th key={c.key} className="text-left px-3 py-2 font-medium border-b border-border/50">{c.label}</th>)}<th className="w-20 px-3 py-2 border-b border-border/50">操作</th></tr>
          </thead>
          <tbody>
            {items.map((row) => (
              <tr key={row.id} className="hover:bg-bg-elevated/40">
                {columns.map((c: any) => <td key={c.key} className="px-3 py-2 border-b border-border/30">{c.render ? c.render(row) : String(row[c.key] ?? "")}</td>)}
                <td className="px-3 py-2 border-b border-border/30 whitespace-nowrap">
                  <button onClick={() => openEdit(row)} className="p-1 text-text-tertiary hover:text-accent" title="编辑"><Pencil className="w-3.5 h-3.5" /></button>
                  <button onClick={() => void remove(row)} className="p-1 text-text-tertiary hover:text-danger" title="删除"><Trash2 className="w-3.5 h-3.5" /></button>
                </td>
              </tr>
            ))}
            {items.length === 0 && !loading && <tr><td colSpan={columns.length + 1} className="px-3 py-10 text-center text-text-tertiary">暂无数据</td></tr>}
          </tbody>
        </table>
      </div>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-lg rounded-lg border border-border bg-bg-card shadow-2xl">
            <div className="px-4 py-3 border-b border-border/60 font-semibold text-sm">{editing ? "编辑" : "新建"}{tab === "llm" ? "LLM 配置" : "提示词"}</div>
            <div className="p-4 space-y-3 max-h-[65vh] overflow-auto">
              {fields.map((f) => (
                <label key={f.key} className="block">
                  <span className="block text-xs text-text-secondary mb-1">{f.label}</span>
                  {f.type === "textarea" ? (
                    <textarea value={form[f.key] ?? ""} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} placeholder={f.placeholder} rows={5} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs font-mono outline-none focus:border-accent" />
                  ) : f.type === "checkbox" ? (
                    <input type="checkbox" checked={!!form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.checked })} className="accent-accent" />
                  ) : f.type === "select" ? (
                    <select value={form[f.key] ?? ""} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent">
                      {(f.options || []).map((o) => <option key={o.value} value={o.value} className="bg-bg-card">{o.label}</option>)}
                    </select>
                  ) : (
                    <input
                      type={f.type === "number" ? "number" : f.type === "password" ? "password" : "text"}
                      value={form[f.key] ?? ""}
                      onChange={(e) => setForm({ ...form, [f.key]: f.type === "number" ? Number(e.target.value) : e.target.value })}
                      placeholder={f.placeholder}
                      className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none focus:border-accent"
                    />
                  )}
                </label>
              ))}
            </div>
            <div className="px-4 py-3 border-t border-border/60 flex justify-end gap-2">
              <button onClick={() => setShowForm(false)} className="btn-secondary !py-1.5">取消</button>
              <button onClick={() => void save()} className="btn-primary !py-1.5">保存</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
