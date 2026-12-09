/**
 * MCP 集成页 — 远程 MCP 服务器管理（streamable-http）+ 工具发现同步 + HITL 人工审批
 */
import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2, RefreshCw, CheckCheck, XCircle, Server } from "lucide-react";
import { mcpService } from "@/api/services";
import { confirmAction } from "@/components/ConfirmDialog";
import { toast } from "@/components/ui/Toast";
import Modal from "@/components/ui/Modal";
import DataTable, { Tag, TextAction, type Column } from "@/components/ui/DataTable";
import { Field, Button, PageHeader, TextInput, Select } from "@/components/ui/Form";
import type { McpConfig, McpTool, McpHitlRequest } from "@/types/p3";

const TABS = ["服务器", "审批队列"] as const;

export default function McpPage({ projectId }: { projectId: string }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("服务器");
  const [configs, setConfigs] = useState<McpConfig[]>([]);
  const [requests, setRequests] = useState<McpHitlRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [toolsFor, setToolsFor] = useState<McpConfig | null>(null);
  const [tools, setTools] = useState<McpTool[]>([]);
  const [busyId, setBusyId] = useState<string>("");

  const [open, setOpen] = useState(false);
  const [name, setName] = useState(""); const [url, setUrl] = useState(""); const [transport, setTransport] = useState("streamable-http");
  const [authHeader, setAuthHeader] = useState(""); 
  // FIX-K-MCP：HITL 默认开启（与后端默认一致——此前表单默认 false 且显式回传，会把后端"默认需审批"覆盖为免审批）
  const [requireHitl, setRequireHitl] = useState(true);

  const loadConfigs = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      // FIX-P2-PROJECT：列表按项目隔离后，前端需携带 projectId
      const res = await mcpService.listConfigs(projectId);
      if (res.ok) setConfigs(res.data.items || []);
      else {
        setConfigs([]);
        setLoadError(res.error || "加载 MCP 服务器失败");
        toast.error(res.error || "加载 MCP 服务器失败");
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "加载 MCP 服务器失败";
      setConfigs([]);
      setLoadError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [projectId]);
  const loadRequests = useCallback(async () => {
    try {
      const res = await mcpService.requests("all");
      if (res.ok) setRequests(res.data.items || []);
      else toast.error(res.error || "加载审批队列失败");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "加载审批队列失败");
    }
  }, []);
  useEffect(() => { void loadConfigs(); void loadRequests(); }, [loadConfigs, loadRequests]);
  // 切换项目时清理本地选择，避免旧项目数据残留
  useEffect(() => {
    setToolsFor(null);
    setTools([]);
    setBusyId("");
    setOpen(false);
  }, [projectId]);

  const create = async () => {
    if (!name.trim() || !url.trim()) { toast.error("名称与 URL 必填"); return; }
    const headers: Record<string, string> = {};
    if (authHeader.trim()) {
      const idx = authHeader.indexOf(":");
      if (idx > 0) headers[authHeader.slice(0, idx).trim()] = authHeader.slice(idx + 1).trim();
    }
    const res = await mcpService.createConfig(projectId, { name, url, transport, headers, requireHitl });
    if (!res.ok) { toast.error(res.error || "创建失败"); return; }
    toast.success("MCP 服务器已添加"); setOpen(false); setName(""); setUrl(""); setAuthHeader("");
    void loadConfigs();
  };

  const doSync = async (cfg: McpConfig) => {
    if (busyId) return;
    setBusyId(cfg.id);
    try {
      toast.info("正在发现工具…");
      const res = await mcpService.sync(cfg.id);
      if (!res.ok) { toast.error(res.error || "同步失败"); return; }
      toast.success(`发现 ${res.data.count} 个工具`); void loadConfigs();
    } finally {
      setBusyId("");
    }
  };

  const doDelete = async (cfg: McpConfig) => {
    if (!(await confirmAction({ title: "删除 MCP 服务器？", message: `将永久删除「${cfg.name}」及其工具。`, confirmLabel: "确认删除" }))) return;
    const res = await mcpService.deleteConfig(cfg.id);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("已删除"); void loadConfigs();
  };

  const openTools = async (cfg: McpConfig) => {
    setToolsFor(cfg);
    const res = await mcpService.listTools(cfg.id);
    if (res.ok) setTools(res.data.items || []);
    else toast.error(res.error || "加载工具失败");
  };

  const resolve = async (req: McpHitlRequest, decision: "approved" | "rejected") => {
    const res = await mcpService.resolve(req.id, decision);
    if (!res.ok) { toast.error(res.error || "操作失败"); return; }
    toast.success(decision === "approved" ? "已批准" : "已拒绝"); void loadRequests();
  };

  const configColumns: Column<McpConfig>[] = [
    { key: "name", title: "名称", render: (r) => <span className="font-medium text-text">{r.name}</span> },
    { key: "url", title: "URL", render: (r) => <span className="text-xs text-text-tertiary break-all">{r.url}</span> },
    { key: "transport", title: "协议", align: "center", render: (r) => <Tag color="blue">{r.transport}</Tag> },
    { key: "toolCount", title: "工具数", align: "center" },
    { key: "requireHitl", title: "HITL", align: "center", render: (r) => <Tag color={r.requireHitl ? "orange" : "gray"}>{r.requireHitl ? "需审批" : "免审批"}</Tag> },
    { key: "isActive", title: "状态", align: "center", render: (r) => <Tag color={r.isActive ? "green" : "gray"}>{r.isActive ? "启用" : "停用"}</Tag> },
  ];

  return (
    <div className="space-y-4">
      <PageHeader title="MCP 工具集成" count={tab === "服务器" ? configs.length : requests.length}
        actions={
          <div className="flex items-center gap-2">
            {TABS.map((t) => (
              <button key={t} onClick={() => { setTab(t); if (t === "审批队列") void loadRequests(); }}
                className={`rounded px-3 py-1.5 text-xs font-medium ${tab === t ? "bg-accent text-white" : "text-text-tertiary hover:text-text"}`}>{t}</button>
            ))}
            <Button variant="secondary" onClick={() => void (tab === "服务器" ? loadConfigs() : loadRequests())}><RefreshCw className="w-3.5 h-3.5" /></Button>
            {tab === "服务器" && <Button onClick={() => setOpen(true)}><Plus className="w-3.5 h-3.5" /> 添加 MCP 服务器</Button>}
          </div>
        } />

      {tab === "服务器" ? (
        loadError && !configs.length ? (
          <div className="space-y-2 rounded-lg border border-border/60 bg-bg-card p-8 text-center">
            <div className="text-xs text-danger">{loadError}</div>
            <Button variant="secondary" onClick={() => void loadConfigs()}>重试</Button>
          </div>
        ) : (
        <DataTable columns={configColumns} rows={configs} loading={loading} emptyText="暂无 MCP 服务器" emptyHint="添加远程 MCP 服务器后可发现并调用其工具"
          rowActions={(cfg) => (
            <>
              <TextAction icon={<Server className="w-3.5 h-3.5" />} label="工具" onClick={() => void openTools(cfg)} />
              <TextAction icon={<RefreshCw className="w-3.5 h-3.5" />} label="同步工具" onClick={() => void doSync(cfg)} />
              <TextAction icon={<Trash2 className="w-3.5 h-3.5" />} label="删除" danger onClick={() => void doDelete(cfg)} />
            </>
          )} />
        )
      ) : (
        <div className="space-y-2">
          {requests.map((r) => (
            <div key={r.id} className="flex items-start gap-3 rounded-lg border border-border/60 bg-bg-card p-3">
              <Tag color={r.status === "pending" ? "orange" : r.status === "approved" ? "green" : r.status === "rejected" ? "red" : "gray"}>{r.status}</Tag>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-text">{r.toolName}</div>
                <div className="mt-1 text-xs text-text-tertiary break-all">{JSON.stringify(r.arguments)}</div>
                <div className="mt-0.5 text-[11px] text-text-tertiary">过期：{r.expiresAt.slice(0, 16).replace("T", " ")}</div>
              </div>
              {r.status === "pending" && (
                <div className="flex gap-2">
                  <Button variant="secondary" onClick={() => void resolve(r, "approved")}><CheckCheck className="w-3.5 h-3.5" /> 批准</Button>
                  <Button variant="danger" onClick={() => void resolve(r, "rejected")}><XCircle className="w-3.5 h-3.5" /> 拒绝</Button>
                </div>
              )}
            </div>
          ))}
          {!requests.length && <div className="rounded-lg border border-border/60 bg-bg-card p-6 text-center text-xs text-text-tertiary">暂无审批请求</div>}
        </div>
      )}

      {/* 添加 MCP */}
      <Modal open={open} title="添加 MCP 服务器" onClose={() => setOpen(false)}
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>取消</Button><Button onClick={() => void create()}>添加</Button></>}>
        <div className="space-y-3">
          <Field label="名称"><TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="如：playwright-mcp" /></Field>
          <Field label="服务器 URL" hint="streamable-http 端点，如 https://…/mcp"><TextInput value={url} onChange={(e) => setUrl(e.target.value)} /></Field>
          <Field label="传输协议">
            <Select value={transport} onChange={(e) => setTransport(e.target.value)}>
              <option value="streamable-http">streamable-http</option><option value="sse">SSE</option>
            </Select>
          </Field>
          <Field label="认证头（可选）" hint="格式 Authorization: Bearer xxx"><TextInput value={authHeader} onChange={(e) => setAuthHeader(e.target.value)} placeholder="Authorization: Bearer …" /></Field>
          <label className="flex items-center gap-2 text-xs text-text">
            <input type="checkbox" className="w-3.5 h-3.5 accent-accent" checked={requireHitl} onChange={(e) => setRequireHitl(e.target.checked)} />
            所有工具调用前需人工审批（HITL）
          </label>
        </div>
      </Modal>

      {/* 工具列表 */}
      {toolsFor && (
        <Modal open title={`工具：${toolsFor.name}`} onClose={() => { setToolsFor(null); setTools([]); }} width="max-w-2xl">
          <div className="space-y-2">
            {tools.map((t) => (
              <div key={t.id} className="rounded-lg border border-border/60 bg-bg-elevated/40 p-3">
                <div className="text-sm font-medium text-text">{t.name}</div>
                {t.description && <div className="mt-1 text-xs text-text-secondary">{t.description}</div>}
              </div>
            ))}
            {!tools.length && <div className="py-6 text-center text-xs text-text-tertiary">尚未同步工具，请先点「同步工具」</div>}
          </div>
        </Modal>
      )}
    </div>
  );
}
