import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw, PlugZap } from "lucide-react";
import { autotestService } from "@/api/services";
import { confirmAction } from "@/components/ConfirmDialog";
import { toast } from "@/components/ui/Toast";
import Modal from "@/components/ui/Modal";
import DataTable, { type Column } from "@/components/ui/DataTable";
import { Field, TextInput, TextArea, Select, Checkbox, Button, PageHeader } from "@/components/ui/Form";
import type { LlmConfig, AiPrompt, PromptTemplate } from "@/types/autotest";
import PromptTemplateModal from "./PromptTemplateModal";

const PROVIDER_OPTIONS = [
  { value: "openai_compatible", label: "OpenAI 兼容" },
  { value: "deepseek", label: "DeepSeek" },
  { value: "qwen", label: "通义千问" },
  { value: "ollama", label: "Ollama" },
];
const PROMPT_TYPE_OPTIONS = [
  { value: "general", label: "通用" },
  { value: "test_case_execution", label: "用例执行" },
  { value: "analysis", label: "分析" },
];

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
  { key: "contextLimit", label: "上下文上限", type: "number", placeholder: "8192" },
  { key: "requestTimeout", label: "请求超时(ms)", type: "number", placeholder: "60000" },
  { key: "maxRetries", label: "失败重试次数", type: "number", placeholder: "2" },
  { key: "supportsVision", label: "支持视觉", type: "checkbox" },
  { key: "enableStreaming", label: "流式输出", type: "checkbox" },
  { key: "isActive", label: "启用", type: "checkbox" },
];

const promptFields: FieldDef[] = [
  { key: "name", label: "名称" },
  { key: "type", label: "类型", type: "select", options: PROMPT_TYPE_OPTIONS },
  { key: "content", label: "内容", type: "textarea" },
  { key: "isActive", label: "启用", type: "checkbox" },
];

/** SP4：LLM 配置 + 提示词管理（两个页签；侧边栏两个菜单分别定位到对应页签） */
export default function AiConfigsPage({ projectId, initialTab = "llm" }: { projectId: string; initialTab?: "llm" | "prompts" }) {
  const [tab, setTab] = useState<"llm" | "prompts">(initialTab);
  // 路由变化时跟随菜单定位（同一组件在 /ai/configs 与 /ai/prompts 间复用）
  useEffect(() => { setTab(initialTab); setShowForm(false); setEditing(null); }, [initialTab]);
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState<string | null>(null);
  const [modelOptions, setModelOptions] = useState<string[]>([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  // 模型候选下拉（自定义 combobox：datalist 在 Chrome 下空值点击不弹候选，改自绘下拉保证点击可选）
  const [modelOpen, setModelOpen] = useState(false);
  const [modelFilter, setModelFilter] = useState("");
  const modelBoxRef = useRef<HTMLDivElement>(null);
  const [templateOpen, setTemplateOpen] = useState(false);

  const fields = tab === "llm" ? llmFields : promptFields;

  const load = useCallback(async () => {
    setLoading(true);
    const res = tab === "llm"
      ? await autotestService.aiConfigs.list({ projectId })
      : await autotestService.aiPrompts.list({ projectId });
    if (res.ok) setItems(res.data?.items || []);
    else toast.error(res.error || "加载失败");
    setLoading(false);
  }, [projectId, tab]);

  useEffect(() => { setEditing(null); setShowForm(false); void load(); }, [load]);

  const openNew = () => {
    setEditing(null);
    setModelOptions([]);
    setForm(Object.fromEntries(fields.map((f) => [f.key,
      f.type === "checkbox" ? (f.key === "isActive" || f.key === "enableStreaming")
        : (f.key === "contextLimit" ? 8192 : f.key === "requestTimeout" ? 60000 : f.key === "maxRetries" ? 2 : "")
    ])));
    setShowForm(true);
  };
  const openEdit = (row: any) => {
    setEditing(row);
    setModelOptions([]);
    // 后端不回传 apiKey（仅回传 apiKeyConfigured），留空表示不修改
    setForm(Object.fromEntries(fields.map((f) => [f.key, row[f.key] ?? (f.type === "checkbox" ? false : "")])));
    setShowForm(true);
  };
  const save = async () => {
    const payload: Record<string, any> = { ...form, projectId };
    // 编辑时 API Key 留空则不提交该字段，避免用空串覆盖已保存的密钥
    if (editing && !String(form.apiKey || "").trim()) delete payload.apiKey;
    const service = tab === "llm" ? autotestService.aiConfigs : autotestService.aiPrompts;
    setSaving(true);
    try {
      const res = editing ? await service.update(editing.id, payload, projectId) : await service.create(payload);
      if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      toast.success(editing ? "已更新" : "已创建");
      setShowForm(false);
      void load();
    } finally {
      setSaving(false);
    }
  };
  const testConfig = async (row: any) => {
    setTesting(row.id);
    try {
      const res = await autotestService.testAiConfig(row.id, projectId);
      if (!res.ok || res.data?.ok === false) {
        toast.error(res.error || res.data?.error || "连接测试失败");
        return;
      }
      toast.success(`连接成功（${res.data?.model || row.model}）· 回复：${res.data?.content || "OK"}`);
    } finally {
      setTesting(null);
    }
  };

  /** 按 API 地址 + 密钥拉取可用模型列表（编辑且密钥留空时沿用已存密钥） */
  const fetchModelList = async () => {
    const apiUrl = String(form.apiUrl || "").trim();
    if (!apiUrl) { toast.warning("请先填写 API 地址"); return; }
    setFetchingModels(true);
    try {
      const res = await autotestService.fetchAiModels({
        id: editing?.id, apiUrl, apiKey: String(form.apiKey || "").trim() || undefined, projectId,
      });
      if (!res.ok || res.data?.ok === false) {
        toast.error(res.error || res.data?.error || "获取模型列表失败");
        return;
      }
      const models = res.data?.models || [];
      if (!models.length) { toast.warning("该服务未返回任何模型"); return; }
      setModelOptions(models);
      setModelFilter("");
      setModelOpen(true); // 获取成功后直接展开候选下拉，免去再点一次输入框
      toast.success(`获取到 ${models.length} 个模型，点击模型名即可选择`);
    } finally {
      setFetchingModels(false);
    }
  };

  // 点击下拉区域外关闭（不依赖 input blur，避免先于候选项 click 触发）
  useEffect(() => {
    if (!modelOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (modelBoxRef.current && !modelBoxRef.current.contains(e.target as Node)) setModelOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [modelOpen]);

  const pickModel = (m: string) => {
    setForm((prev) => ({ ...prev, model: m }));
    setModelOpen(false);
  };
  const remove = async (row: any) => {
    const label = tab === "llm" ? "LLM 配置" : "提示词";
    if (!await confirmAction({ title: `删除${label}？`, message: `即将删除“${row.name || row.id}”。`, confirmLabel: "确认删除" })) return;
    const service = tab === "llm" ? autotestService.aiConfigs : autotestService.aiPrompts;
    const res = await service.remove(row.id, projectId);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("已删除");
    void load();
  };

  /** 从模板库导入：填充到新建表单 */
  const useTemplate = (tpl: PromptTemplate) => {
    setTab("prompts");
    setEditing(null);
    setForm({ name: tpl.name, type: tpl.type, content: tpl.content, isActive: true });
    setShowForm(true);
    toast.success("模板已填入，可修改后保存");
  };

  const columns: Column<any>[] = tab === "llm"
    ? [
        { key: "name", title: "名称" },
        { key: "provider", title: "供应商", render: (r: LlmConfig) => PROVIDER_OPTIONS.find((p) => p.value === r.provider)?.label || r.provider },
        { key: "model", title: "模型" },
        { key: "apiKeyConfigured", title: "密钥", render: (r: any) => (r.apiKeyConfigured ? <span className="text-success">已配置</span> : <span className="text-warning">未配置</span>) },
        { key: "isActive", title: "启用", render: (r: LlmConfig) => (r.isActive ? <span className="text-success">是</span> : "否") },
      ]
    : [
        { key: "name", title: "名称" },
        { key: "type", title: "类型" },
        { key: "isActive", title: "启用", render: (r: AiPrompt) => (r.isActive ? "是" : "否") },
      ];

  return (
    <div className="h-full flex flex-col">
      <nav className="flex gap-1 mb-3 shrink-0">
        {([["llm", "LLM 配置"], ["prompts", "提示词"]] as const).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`rounded-lg px-3 py-1.5 text-xs transition-colors ${tab === k ? "bg-accent/10 text-accent font-medium" : "text-text-secondary hover:bg-bg-elevated"}`}
          >
            {label}
          </button>
        ))}
      </nav>

      <PageHeader
        title={tab === "llm" ? "LLM 配置" : "提示词"}
        count={items.length}
        actions={
          <>
            {tab === "prompts" && (
              <Button variant="secondary" onClick={() => setTemplateOpen(true)} className="!py-1.5 !px-2.5">模板库</Button>
            )}
            <Button variant="secondary" onClick={() => void load()} title="刷新"><RefreshCw className="w-3.5 h-3.5" /></Button>
            <Button onClick={openNew}><Plus className="w-3.5 h-3.5" /> 新建</Button>
          </>
        }
      />

      <DataTable
        columns={columns}
        rows={items}
        loading={loading}
        emptyText="暂无数据"
        emptyHint={tab === "llm" ? "点击「新建」添加 LLM 配置" : "点击「新建」添加提示词"}
        rowActions={(row) => (
          <div className="flex gap-1">
            {tab === "llm" && (
              <Button variant="secondary" className="!p-1.5" onClick={() => void testConfig(row)} disabled={testing === row.id} loading={testing === row.id} title="测试连接"><PlugZap className="w-3.5 h-3.5" /></Button>
            )}
            <Button variant="secondary" className="!p-1.5" onClick={() => openEdit(row)} title="编辑"><Pencil className="w-3.5 h-3.5" /></Button>
            <Button variant="danger" className="!p-1.5" onClick={() => void remove(row)} title="删除"><Trash2 className="w-3.5 h-3.5" /></Button>
          </div>
        )}
      />

      <Modal
        open={showForm}
        title={`${editing ? "编辑" : "新建"}${tab === "llm" ? "LLM 配置" : "提示词"}`}
        onClose={() => setShowForm(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowForm(false)}>取消</Button>
            <Button loading={saving} onClick={() => void save()}>保存</Button>
          </>
        }
      >
        <div className="space-y-3">
          {fields.map((f) =>
            f.type === "checkbox" ? (
              <div key={f.key} className="pt-1">
                <Checkbox
                  label={f.label}
                  checked={!!form[f.key]}
                  onChange={(e) => setForm({ ...form, [f.key]: e.target.checked })}
                />
              </div>
            ) : (
              <Field key={f.key} label={f.label} required={f.key === "name"}>
                {f.type === "textarea" ? (
                  <TextArea value={form[f.key] ?? ""} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} placeholder={f.placeholder} rows={5} />
                ) : f.type === "select" ? (
                  <Select value={form[f.key] ?? ""} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}>
                    {(f.options || []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </Select>
                ) : f.key === "model" && tab === "llm" ? (
                  <div className="relative flex gap-2" ref={modelBoxRef}>
                    <div className="relative min-w-0 flex-1">
                      <TextInput
                        value={form[f.key] ?? ""}
                        onChange={(e) => { setForm({ ...form, [f.key]: e.target.value }); setModelFilter(e.target.value); }}
                        onFocus={() => { if (modelOptions.length) { setModelFilter(""); setModelOpen(true); } }}
                        placeholder={modelOptions.length ? "点击输入框下拉选择，或手动输入" : (f.placeholder || "")}
                      />
                      {modelOpen && modelOptions.length > 0 && (
                        <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-auto rounded-lg border border-border bg-bg-card shadow-xl">
                          <div className="sticky top-0 border-b border-border/60 bg-bg-card p-1.5">
                            <input
                              value={modelFilter}
                              onChange={(e) => setModelFilter(e.target.value)}
                              placeholder="输入关键字过滤…"
                              autoFocus
                              className="w-full rounded bg-bg-elevated px-2 py-1 text-xs text-text outline-none focus:ring-1 focus:ring-accent/30"
                            />
                          </div>
                          {modelOptions.filter((m) => m.toLowerCase().includes(modelFilter.toLowerCase())).map((m) => (
                            <button key={m} type="button" onClick={() => pickModel(m)}
                              className={`block w-full truncate px-2.5 py-1.5 text-left text-xs transition-colors ${form[f.key] === m ? "bg-accent/15 text-accent" : "text-text-secondary hover:bg-accent/10 hover:text-accent"}`}
                              title={m}>
                              {m}
                            </button>
                          ))}
                          {modelOptions.filter((m) => m.toLowerCase().includes(modelFilter.toLowerCase())).length === 0 && (
                            <div className="px-2.5 py-2 text-xs text-text-tertiary">无匹配模型（可直接手动输入）</div>
                          )}
                        </div>
                      )}
                    </div>
                    <Button variant="secondary" className="!py-2 !px-3 shrink-0" onClick={() => void fetchModelList()} loading={fetchingModels} title="从 API 地址获取可用模型列表">
                      获取
                    </Button>
                  </div>
                ) : (
                  <TextInput
                    type={f.type === "number" ? "number" : f.type === "password" ? "password" : "text"}
                    value={form[f.key] ?? ""}
                    onChange={(e) => setForm({ ...form, [f.key]: f.type === "number" ? Number(e.target.value) : e.target.value })}
                    placeholder={f.key === "apiKey" && editing ? "已配置，留空则不修改" : f.placeholder}
                  />
                )}
              </Field>
            )
          )}
        </div>
      </Modal>

      <PromptTemplateModal open={templateOpen} onClose={() => setTemplateOpen(false)} onUse={useTemplate} />
    </div>
  );
}
