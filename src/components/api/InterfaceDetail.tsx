import { useCallback, useEffect, useRef, useState } from "react";
import { Send, Save, RefreshCw, Copy, CheckCircle2, XCircle, Loader2 } from "lucide-react";
import { Button, TextInput, Select } from "@/components/ui/Form";
import { toast } from "@/components/ui/Toast";
import {
  KeyValueEditor, BodyEditor, AssertEditor, HooksEditor, ExtractEditor, VariablesEditor, type KeyValueItem,
} from "@/components/api/InterfaceConfigTabs";
import type { ApiInterface, ApiModule } from "@/types/autotest";

/** AutoTest 接口详情配置页签 */
const CONFIG_TABS = [
  { key: "headers", label: "Headers" },
  { key: "params", label: "Params" },
  { key: "path_params", label: "Path Params" },
  { key: "body", label: "Body" },
  { key: "auth", label: "Auth" },
  { key: "variables", label: "Variables" },
  { key: "setup_hooks", label: "Setup Hooks" },
  { key: "teardown_hooks", label: "Teardown Hooks" },
  { key: "extract", label: "Extract" },
  { key: "assert", label: "Assert" },
] as const;

type ConfigTabKey = (typeof CONFIG_TABS)[number]["key"];

export interface InterfaceDraft {
  name: string;
  method: string;
  url: string;
  moduleId: string;
  status: string;
  headers: KeyValueItem[];
  params: KeyValueItem[];
  pathParams: KeyValueItem[];
  body: { type: string; content: any };
  setupHooks: string[];
  teardownHooks: string[];
  extract: Record<string, string>;
  /** 提取元信息：变量名 → { source: "response" | "request" } */
  extractMeta: Record<string, { source?: "response" | "request"; [k: string]: any }>;
  validators: Array<Record<string, any>>;
  /** 接口级变量（执行时注入） */
  variables: Record<string, string>;
}

export interface RunResult {
  status_code: number | null;
  elapsed: number;
  response: { content: string; content_size: number; headers: Record<string, string> };
  request: { method: string; url: string; headers: any[]; body: string };
  validation_results: Array<{ id?: string; source: string; operator: string; target?: string; expected: string; actual?: string; passed?: boolean; message?: string }>;
  extracted_variables: Record<string, string>;
  error_message: string;
  status: string;
}

function parseJson<T>(raw: any, fallback: T): T {
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw !== "string") return raw as T;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

/** 从 api_interfaces 行构造草稿 */
export function toDraft(row: ApiInterface): InterfaceDraft {
  const bodyRaw = parseJson<any>(row.body, {});
  const body = bodyRaw && typeof bodyRaw === "object" && "type" in bodyRaw
    ? { type: String(bodyRaw.type || "none"), content: bodyRaw.content ?? null }
    : (Object.keys(bodyRaw || {}).length ? { type: "json", content: JSON.stringify(bodyRaw, null, 2) } : { type: "none", content: null });
  return {
    name: row.name || "",
    method: row.method || "GET",
    url: row.url || "",
    moduleId: row.moduleId || "",
    status: row.status || "自测中",
    headers: parseJson<KeyValueItem[]>(row.headers, []),
    params: parseJson<KeyValueItem[]>(row.params, []),
    pathParams: parseJson<KeyValueItem[]>(row.pathParams, []),
    body,
    setupHooks: parseJson<string[]>(row.setupHooks, []),
    teardownHooks: parseJson<string[]>(row.teardownHooks, []),
    extract: parseJson<Record<string, string>>(row.extract, {}),
    extractMeta: parseJson<Record<string, { source?: "response" | "request"; [k: string]: any }>>(row.extractMeta, {}),
    validators: parseJson<Array<Record<string, any>>>(row.validators, []),
    variables: parseJson<Record<string, string>>(row.variables, {}),
  };
}

interface InterfaceDetailProps {
  projectId: string;
  modules: ApiModule[];
  environmentId: string;
  /** 环境列表（来自 environments 表，接口调试的数据源） */
  environments?: Array<{ id: string; name: string }>;
  onEnvironmentChange?: (id: string) => void;
  /** 受控草稿（父级保存） */
  draft: InterfaceDraft;
  onDraftChange: (draft: InterfaceDraft) => void;
  onSave: () => void;
  saving: boolean;
  /** 接口已保存（有 id）才能调试 */
  interfaceId: string;
  onRun: (draft: InterfaceDraft) => Promise<RunResult | null>;
}

/**
 * AutoTest 风格接口详情页 — 三段式：
 * ① 接口信息头（方法/URL/模块/状态 + 发送/保存）
 * ② 请求配置区（9 页签）
 * ③ 可拖拽响应区（status/耗时/大小 + 断言 + 提取变量）
 */
export default function InterfaceDetail({
  projectId, modules, environmentId, environments, onEnvironmentChange, draft, onDraftChange, onSave, saving, interfaceId, onRun,
}: InterfaceDetailProps) {
  const [tab, setTab] = useState<ConfigTabKey>("headers");
  const [result, setResult] = useState<RunResult | null>(null);
  const [sending, setSending] = useState(false);
  const [viewMode, setViewMode] = useState<"definition" | "preview">("definition");
  const [constraintSnapshot, setConstraintSnapshot] = useState<any>(null);

  // 响应区高度（可拖拽）
  const [responseHeight, setResponseHeight] = useState(200);
  const dragRef = useRef<{ startY: number; startHeight: number; maxHeight: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    const container = containerRef.current;
    if (!container) return;
    const responseEl = container.querySelector("[data-response-panel]") as HTMLElement | null;
    if (!responseEl) return;
    dragRef.current = {
      startY: e.clientY,
      startHeight: responseEl.getBoundingClientRect().height,
      maxHeight: Math.max(120, container.getBoundingClientRect().height - 140),
    };
    document.body.style.userSelect = "none";
    const move = (ev: MouseEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const next = Math.min(Math.max(d.startHeight - (ev.clientY - d.startY), 80), d.maxHeight);
      setResponseHeight(Math.round(next));
    };
    const up = () => {
      dragRef.current = null;
      document.body.style.userSelect = "";
      document.removeEventListener("mousemove", move);
      document.removeEventListener("mouseup", up);
    };
    document.addEventListener("mousemove", move);
    document.addEventListener("mouseup", up);
  }, []);

  // 读取约束快照（预览视图）
  useEffect(() => {
    if (viewMode !== "preview" || !interfaceId) return;
    let cancelled = false;
    void (async () => {
      const res = await fetch(`/api/autotest/api/interfaces/${interfaceId}?projectId=${encodeURIComponent(projectId)}`);
      if (!res.ok) return;
      const data = await res.json();
      if (cancelled) return;
      setConstraintSnapshot(parseJson<any>(data.constraints, null));
    })();
    return () => { cancelled = true; };
  }, [viewMode, interfaceId, projectId]);

  const send = async () => {
    if (!interfaceId) { toast.warning("请先保存接口后再调试"); return; }
    if (!draft.url.trim()) { toast.warning("请输入请求路径"); return; }
    if (!environmentId && !/^https?:\/\//i.test(draft.url.trim())) {
      toast.warning("请选择环境"); return;
    }
    setSending(true);
    try {
      const res = await onRun(draft);
      setResult(res);
    } finally {
      setSending(false);
    }
  };

  const patch = (p: Partial<InterfaceDraft>) => onDraftChange({ ...draft, ...p });
  const snapshot = constraintSnapshot?.constraints;

  return (
    <div ref={containerRef} className="h-full flex flex-col min-h-0">
      {/* ① 接口信息头 */}
      <div className="shrink-0 rounded-lg border border-border/60 bg-bg-card p-3 shadow-sm mb-2">
        <div className="flex items-center gap-2">
          <Select value={draft.method} onChange={(e) => patch({ method: e.target.value })} className="!w-24 shrink-0" aria-label="请求方法">
            {["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"].map((m) => <option key={m}>{m}</option>)}
          </Select>
          <TextInput value={draft.url} onChange={(e) => patch({ url: e.target.value })} placeholder="请求路径，如 /api/users" className="flex-1 font-mono" />
          {/* 调试环境：接口执行按 environmentId 解析 baseUrl/变量（environments 表） */}
          <Select
            value={environmentId}
            onChange={(e) => onEnvironmentChange?.(e.target.value)}
            className="!w-44 shrink-0"
            aria-label="调试环境"
          >
            <option value="">（未选环境）</option>
            {(environments || []).map((env) => <option key={env.id} value={env.id}>{env.name}</option>)}
          </Select>
          <Select value={draft.moduleId} onChange={(e) => patch({ moduleId: e.target.value })} className="!w-40 shrink-0" aria-label="所属模块">
            <option value="">（未选模块）</option>
            {modules.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </Select>
          <TextInput value={draft.name} onChange={(e) => patch({ name: e.target.value })} placeholder="接口名称" className="!w-40 shrink-0" />
          <Button variant="secondary" onClick={() => void send()} loading={sending} className="!py-1.5 shrink-0">
            {sending ? <Loader2 className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />} 发送
          </Button>
          <Button onClick={onSave} loading={saving} className="!py-1.5 shrink-0">
            <Save className="w-3.5 h-3.5" /> 保存
          </Button>
        </div>
      </div>

      {/* ② 请求配置区 */}
      <div className="flex-1 min-h-0 flex flex-col rounded-lg border border-border/60 bg-bg-card shadow-sm overflow-hidden">
        <div className="flex items-center justify-between px-3 py-2 border-b border-border/60 shrink-0">
          <div className="flex gap-1">
            <button
              onClick={() => setViewMode("definition")}
              className={`rounded-md px-2.5 py-1 text-[11px] transition-colors ${viewMode === "definition" ? "bg-accent/10 text-accent font-medium" : "bg-bg-elevated text-text-tertiary hover:text-text"}`}
            >
              定义
            </button>
            <button
              onClick={() => setViewMode("preview")}
              className={`rounded-md px-2.5 py-1 text-[11px] transition-colors ${viewMode === "preview" ? "bg-accent/10 text-accent font-medium" : "bg-bg-elevated text-text-tertiary hover:text-text"}`}
            >
              预览
            </button>
          </div>
          {viewMode === "preview" && <span className="text-[11px] text-text-tertiary">导入文档时固化的参数约束（只读）</span>}
        </div>

        {viewMode === "preview" ? (
          <div className="flex-1 min-h-0 overflow-auto p-4">
            {!snapshot?.matched ? (
              <div className="py-16 text-center text-xs text-text-tertiary">
                该接口没有导入时的约束快照（手工创建或非文档导入）
              </div>
            ) : (
              <div className="space-y-4 text-xs">
                <div className="text-[11px] text-text-tertiary">
                  来源文档：{constraintSnapshot.document_name || "—"}（{constraintSnapshot.document_format} {constraintSnapshot.document_version}）
                </div>
                {(["path", "query", "header"] as const).map((kind) => {
                  const list = snapshot.params?.[kind] || [];
                  if (!list.length) return null;
                  return (
                    <div key={kind}>
                      <div className="mb-1.5 font-medium text-text-secondary">
                        {kind === "path" ? "路径参数" : kind === "query" ? "查询参数" : "请求头"}
                      </div>
                      <div className="rounded-lg border border-border/60 overflow-hidden">
                        <div className="grid grid-cols-[1fr_90px_80px] gap-2 px-3 py-1.5 bg-bg-elevated/60 text-[11px] text-text-tertiary">
                          <span>名称</span><span>类型</span><span>必填</span>
                        </div>
                        {list.map((p: any, i: number) => (
                          <div key={i} className="grid grid-cols-[1fr_90px_80px] gap-2 px-3 py-1.5 border-t border-border/30">
                            <span className="font-mono">{p.name}</span>
                            <span className="text-text-tertiary">{p.type}</span>
                            <span>{p.required ? "是" : "否"}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
                {snapshot.body_fields?.length > 0 && (
                  <div>
                    <div className="mb-1.5 font-medium text-text-secondary">请求体字段</div>
                    <div className="rounded-lg border border-border/60 overflow-hidden">
                      <div className="grid grid-cols-[1fr_90px_80px] gap-2 px-3 py-1.5 bg-bg-elevated/60 text-[11px] text-text-tertiary">
                        <span>字段</span><span>类型</span><span>必填</span>
                      </div>
                      {snapshot.body_fields.map((f: any, i: number) => (
                        <div key={i} className="grid grid-cols-[1fr_90px_80px] gap-2 px-3 py-1.5 border-t border-border/30">
                          <span className="font-mono">{f.name}</span>
                          <span className="text-text-tertiary">{f.type}</span>
                          <span>{f.required ? "是" : "否"}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {snapshot.response && (
                  <div>
                    <div className="mb-1.5 font-medium text-text-secondary">响应</div>
                    <div className="rounded-lg border border-border/60 px-3 py-2 text-text-secondary">
                      <span className="font-mono">{snapshot.response.status}</span>
                      {snapshot.response.description && <span className="ml-2 text-text-tertiary">{snapshot.response.description}</span>}
                    </div>
                  </div>
                )}
                {snapshot.notes?.length > 0 && (
                  <ul className="list-disc pl-5 text-[11px] text-warning">
                    {snapshot.notes.map((n: string, i: number) => <li key={i}>{n}</li>)}
                  </ul>
                )}
              </div>
            )}
          </div>
        ) : (
          <>
            <nav className="flex gap-1 px-3 py-2 border-b border-border/60 shrink-0 overflow-x-auto">
              {CONFIG_TABS.map((t) => (
                <button
                  key={t.key}
                  onClick={() => setTab(t.key)}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] transition-colors ${
                    tab === t.key ? "bg-accent/10 text-accent font-medium" : "bg-bg-elevated text-text-tertiary hover:text-text"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </nav>
            <div className="flex-1 min-h-0 overflow-auto">
              {tab === "headers" && <KeyValueEditor items={draft.headers} onChange={(headers) => patch({ headers })} keyPlaceholder="Header 名" />}
              {tab === "params" && <KeyValueEditor items={draft.params} onChange={(params) => patch({ params })} keyPlaceholder="参数名" />}
              {tab === "path_params" && <KeyValueEditor items={draft.pathParams} onChange={(pathParams) => patch({ pathParams })} keyPlaceholder="路径参数名" />}
              {tab === "body" && <BodyEditor body={draft.body} onChange={(body) => patch({ body })} />}
              {tab === "auth" && <div className="py-16 text-center text-xs text-text-tertiary">暂未实现认证配置</div>}
              {tab === "variables" && <VariablesEditor variables={draft.variables} onChange={(variables) => patch({ variables })} />}
              {tab === "setup_hooks" && <HooksEditor hooks={draft.setupHooks} onChange={(setupHooks) => patch({ setupHooks })} kind="setup" />}
              {tab === "teardown_hooks" && <HooksEditor hooks={draft.teardownHooks} onChange={(teardownHooks) => patch({ teardownHooks })} kind="teardown" />}
              {tab === "extract" && <ExtractEditor extract={draft.extract} extractMeta={draft.extractMeta} onChange={(extract) => patch({ extract })} onMetaChange={(extractMeta) => patch({ extractMeta })} />}
              {tab === "assert" && <AssertEditor validators={draft.validators} onChange={(validators) => patch({ validators })} />}
            </div>
          </>
        )}
      </div>

      {/* 拖拽条 */}
      <div
        onMouseDown={onMouseDown}
        className="h-2.5 shrink-0 cursor-row-resize bg-bg-elevated hover:bg-accent/20 transition-colors flex items-center justify-center gap-0.5"
        title="拖动调整响应区高度"
      >
        <span className="w-5 h-[2px] rounded-full bg-text-tertiary/70" />
        <span className="w-5 h-[2px] rounded-full bg-text-tertiary/70" />
        <span className="w-5 h-[2px] rounded-full bg-text-tertiary/70" />
      </div>

      {/* ③ 响应区 */}
      <div data-response-panel style={{ height: responseHeight }} className="shrink-0 rounded-lg border border-border/60 bg-bg-card shadow-sm overflow-hidden flex flex-col">
        <div className="flex items-center gap-3 px-3 py-2 border-b border-border/60 shrink-0">
          <span className="text-xs font-semibold text-text-secondary">响应</span>
          {result && (
            <>
              <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                result.status_code && result.status_code >= 400 ? "bg-danger/10 text-danger" : "bg-success/10 text-success"
              }`}>
                {result.status_code ?? "—"}
              </span>
              <span className="text-[11px] text-text-tertiary">{result.elapsed} ms</span>
              <span className="text-[11px] text-text-tertiary">{result.response?.content_size ?? 0} B</span>
            </>
          )}
          {result?.response?.content && (
            <button
              onClick={() => { void navigator.clipboard?.writeText(result.response.content); toast.success("响应内容已复制"); }}
              className="ml-auto flex items-center gap-1 text-[11px] text-text-tertiary hover:text-accent"
            >
              <Copy className="w-3 h-3" /> 复制
            </button>
          )}
          {!result && <span className="ml-auto text-[11px] text-text-tertiary">点击「发送」执行请求</span>}
        </div>
        <div className="flex-1 min-h-0 overflow-auto p-3">
          {!result && <div className="py-10 text-center text-xs text-text-tertiary">暂无响应</div>}
          {result && (
            <div className="space-y-3">
              {result.error_message && (
                <div className="rounded-lg border border-danger/40 bg-danger/5 px-3 py-2 text-xs text-danger">{result.error_message}</div>
              )}
              {result.validation_results?.length > 0 && (
                <div>
                  <div className="mb-1.5 text-[11px] font-medium text-text-secondary">断言结果</div>
                  <div className="space-y-1">
                    {result.validation_results.map((v, i) => (
                      <div key={i} className="flex items-center gap-2 text-[11px]">
                        {v.passed ? <CheckCircle2 className="w-3.5 h-3.5 text-success" /> : <XCircle className="w-3.5 h-3.5 text-danger" />}
                        <span className="font-mono text-text-tertiary">{v.source}{v.target ? `.${v.target}` : ""} {v.operator} {v.expected}</span>
                        {v.actual !== undefined && <span className="font-mono text-text-tertiary">实际: {v.actual}</span>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {Object.keys(result.extracted_variables || {}).length > 0 && (
                <div>
                  <div className="mb-1.5 text-[11px] font-medium text-text-secondary">提取变量</div>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(result.extracted_variables).map(([k, v]) => (
                      <span key={k} className="rounded bg-bg-elevated px-2 py-0.5 text-[11px] font-mono">{k} = {String(v)}</span>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <div className="mb-1.5 text-[11px] font-medium text-text-secondary">响应体</div>
                <pre className="rounded-lg bg-bg-elevated/60 p-3 text-[11px] font-mono whitespace-pre-wrap break-words max-h-full">{result.response?.content || "（空）"}</pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
