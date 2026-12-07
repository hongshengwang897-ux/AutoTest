import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw, Upload, List, FileText, Sparkles } from "lucide-react";
import ModuleTree from "@/components/ModuleTree";
import { autotestService, environmentsService } from "@/api/services";
import type { ApiInterface, ApiModule } from "@/types/autotest";
import Modal from "@/components/ui/Modal";
import DataTable, { TextAction, Tag, type Column } from "@/components/ui/DataTable";
import Popconfirm from "@/components/ui/Popconfirm";
import { Field, TextInput, TextArea, Select, Button } from "@/components/ui/Form";
import { toast } from "@/components/ui/Toast";
import { promptAction } from "@/components/PromptDialog";
import ImportDialog from "@/components/ui/ImportDialog";
import ExportMenu from "@/components/ui/ExportMenu";
import InterfaceDetail, { toDraft, type InterfaceDraft, type RunResult } from "@/components/api/InterfaceDetail";

/** 页签 1：接口管理 — AutoTest 模式：列表 / 详情 双视图 */
export default function InterfaceManage({ projectId }: { projectId: string }) {
  const [modules, setModules] = useState<ApiModule[]>([]);
  const [selectedModuleId, setSelectedModuleId] = useState("");
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<ApiInterface[]>([]);
  const [editing, setEditing] = useState<ApiInterface | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);

  // 详情视图状态
  const [viewMode, setViewMode] = useState<"list" | "detail">("list");
  const [activeId, setActiveId] = useState("");
  const [draft, setDraft] = useState<InterfaceDraft | null>(null);
  const [environmentId, setEnvironmentId] = useState("");
  const [environments, setEnvironments] = useState<Array<{ id: string; name: string }>>([]);

  // AI 生成用例状态
  const [aiTarget, setAiTarget] = useState<ApiInterface | null>(null);
  const [aiHint, setAiHint] = useState("");
  const [aiEnvId, setAiEnvId] = useState("");
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiResult, setAiResult] = useState<{ finalStatus: string; attempts: number } | null>(null);

  const loadModules = async () => {
    const res = await autotestService.apiModules.list({ projectId });
    if (res.ok) setModules(res.data.items);
  };
  const loadItems = async () => {
    const res = await autotestService.apiInterfaces.list({ projectId, moduleId: selectedModuleId || undefined });
    if (res.ok) setItems(res.data.items);
    else toast.error(res.error || "加载接口失败");
  };
  const loadEnvironments = async () => {
    // 接口调试的环境来自 environments 表（runApiTest 按 environmentId 查这张表），
    // 不能用 uiEnvConfigs（UI 自动化环境），否则选了也解析不到
    const res = await environmentsService.list({ scope: "api" });
    if (res.ok) {
      const items = (res.data.items || []).map((e) => ({ id: e.id, name: e.name }));
      setEnvironments(items);
      if (items[0]) setEnvironmentId((prev) => prev || items[0].id);
    }
  };

  const openAiGenerate = (row: ApiInterface) => {
    setAiTarget(row);
    setAiHint("");
    setAiEnvId(environmentId);
    setAiResult(null);
  };

  const generateAiCase = async () => {
    if (!aiTarget) return;
    setAiGenerating(true);
    setAiResult(null);
    try {
      const res = await autotestService.generateApiCase({
        projectId, interfaceId: aiTarget.id,
        environmentId: aiEnvId || undefined,
        userHint: aiHint.trim() || undefined,
      });
      if (!res.ok) {
        const msg = String(res.error || "生成失败");
        toast.error(msg.includes("未配置") ? "请先在「AI 配置」中启用 LLM 配置" : msg);
        return;
      }
      const label = res.data.finalStatus === "success" ? "成功" : `未通过（${res.data.finalStatus}，已尝试 ${res.data.attempts} 次）`;
      setAiResult({ finalStatus: res.data.finalStatus, attempts: res.data.attempts });
      toast.success(`AI 用例生成${label}`);
    } finally {
      setAiGenerating(false);
    }
  };

  useEffect(() => {
    setActiveId("");
    setDraft(null);
    setViewMode("list");
    setEnvironmentId("");
    setSelectedModuleId("");
    void loadModules();
    void loadItems();
    void loadEnvironments();
  }, [projectId]);
  useEffect(() => { void loadItems(); }, [selectedModuleId]);

  const filteredItems = useMemo(() => {
    const kw = search.trim().toLowerCase();
    if (!kw) return items;
    return items.filter((i) => i.name.toLowerCase().includes(kw) || String(i.url || "").toLowerCase().includes(kw));
  }, [items, search]);

  const activeInterface = useMemo(() => items.find((i) => i.id === activeId) || null, [items, activeId]);

  // 切换接口时载入草稿
  useEffect(() => {
    if (!activeInterface) { setDraft(null); return; }
    setDraft(toDraft(activeInterface));
  }, [activeInterface?.id]);

  const openNew = () => {
    setEditing(null);
    setForm({ name: "", type: "http", method: "GET", url: "", status: "自测中", headers: "[]", params: "[]", pathParams: "[]", body: "{}", sqlMethod: "", sql: "", sqlParams: "[]", sqlSize: 0, constraints: "{}", moduleId: selectedModuleId });
    setShowForm(true);
  };
  const openEdit = (row: ApiInterface) => {
    setEditing(row);
    setForm({
      name: row.name, type: row.type, method: row.method, url: row.url, status: row.status,
      headers: JSON.stringify(row.headers, null, 2), params: JSON.stringify(row.params, null, 2),
      pathParams: JSON.stringify(row.pathParams, null, 2), body: JSON.stringify(row.body, null, 2),
      sqlMethod: row.sqlMethod, sql: row.sql, sqlParams: row.sqlParams, sqlSize: row.sqlSize,
      constraints: JSON.stringify(row.constraints, null, 2), moduleId: row.moduleId,
    });
    setShowForm(true);
  };
  const save = async () => {
    try {
      const payload = {
        ...form, projectId, moduleId: form.moduleId || selectedModuleId,
        headers: JSON.parse(form.headers || "[]"), params: JSON.parse(form.params || "[]"),
        pathParams: JSON.parse(form.pathParams || "[]"), body: JSON.parse(form.body || "{}"),
        sqlParams: JSON.parse(form.sqlParams || "[]"), constraints: JSON.parse(form.constraints || "{}"),
      };
      const res = editing ? await autotestService.apiInterfaces.update(editing.id, payload, projectId) : await autotestService.apiInterfaces.create(payload);
      if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      toast.success(editing ? "已更新" : "已创建");
      setShowForm(false);
      void loadItems();
      if (!editing) { setActiveId(res.data.id); setViewMode("detail"); }
    } catch { toast.error("JSON 字段格式错误，请检查"); }
  };
  const del = async (row: ApiInterface) => {
    const res = await autotestService.apiInterfaces.remove(row.id, projectId);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("已删除");
    if (activeId === row.id) { setActiveId(""); setViewMode("list"); }
    void loadItems();
  };
  const createModule = async (parentId: string, level: number) => {
    const name = await promptAction({ title: "新建模块", label: "模块名称", placeholder: "输入模块名称" });
    if (!name?.trim()) return;
    const res = await autotestService.apiModules.create({ projectId, name: name.trim(), parentId, level, sortOrder: modules.length + 1 });
    if (!res.ok) { toast.error(res.error || "创建模块失败"); return; }
    void loadModules();
  };
  const deleteModule = async (id: string) => {
    const res = await autotestService.apiModules.remove(id, projectId);
    if (!res.ok) { toast.error(res.error || "删除模块失败"); return; }
    if (selectedModuleId === id) setSelectedModuleId("");
    void loadModules();
  };

  /** 详情页保存 */
  const saveDetail = async () => {
    if (!draft) return;
    if (!draft.name.trim()) { toast.warning("请输入接口名称"); return; }
    if (!draft.moduleId) { toast.warning("请选择模块"); return; }
    if (!draft.url.trim()) { toast.warning("请输入请求路径"); return; }
    setSaving(true);
    try {
      const payload = {
        projectId,
        name: draft.name,
        method: draft.method,
        url: draft.url,
        moduleId: draft.moduleId,
        status: draft.status,
        headers: JSON.stringify(draft.headers),
        params: JSON.stringify(draft.params),
        pathParams: JSON.stringify(draft.pathParams),
        body: JSON.stringify(draft.body),
        constraints: typeof activeInterface?.constraints === "string"
          ? activeInterface.constraints
          : JSON.stringify(activeInterface?.constraints || {}),
        setupHooks: draft.setupHooks || [],
        teardownHooks: draft.teardownHooks || [],
        variables: draft.variables || {},
        validators: draft.validators || [],
        extract: draft.extract || {},
        extractMeta: draft.extractMeta || {},
      } as Partial<ApiInterface>;
      const res = activeId
        ? await autotestService.apiInterfaces.update(activeId, payload, projectId)
        : await autotestService.apiInterfaces.create(payload);
      if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      toast.success("保存成功");
      if (!activeId) setActiveId(res.data.id);
      void loadItems();
    } finally {
      setSaving(false);
    }
  };

  /** 详情页调试 */
  const runDetail = async (d: InterfaceDraft): Promise<RunResult | null> => {
    const res = await autotestService.runInterface(activeId, projectId, {
      environmentId,
      method: d.method,
      url: d.url,
      headers: d.headers,
      params: d.params,
      pathParams: d.pathParams,
      body: d.body,
      variables: d.variables,
      validators: d.validators,
      setupHooks: d.setupHooks,
      teardownHooks: d.teardownHooks,
      extract: d.extract,
      extractMeta: d.extractMeta,
    });
    if (!res.ok) { toast.error(res.error || "调试失败"); return null; }
    return res.data as unknown as RunResult;
  };

  const tableColumns: Column<ApiInterface>[] = [
    { key: "name", title: "名称" },
    { key: "type", title: "类型", render: (r) => <Tag color="blue">{r.type}</Tag> },
    { key: "method", title: "方法", render: (r) => <span className="font-mono text-accent">{r.method}</span> },
    {
      key: "url", title: "URL",
      render: (r) => {
        const val = String(r.url || "");
        return val ? <span title={val} className="block max-w-xs truncate font-mono text-accent">{val}</span> : <span className="text-text-tertiary">-</span>;
      },
    },
    { key: "status", title: "状态", render: (r) => (r.status ? <Tag color="gray">{r.status}</Tag> : <span className="text-text-tertiary">-</span>) },
  ];

  const selectedModuleName = selectedModuleId ? (modules.find((m) => m.id === selectedModuleId)?.name || "当前模块") : "全部";

  return (
    <div className="h-full flex gap-3">
      <aside className="w-56 shrink-0 rounded-lg border border-border/60 bg-bg-card p-2">
        <ModuleTree nodes={modules} selectedId={selectedModuleId} onSelect={(id) => setSelectedModuleId(id)} onCreate={(p, l) => void createModule(p, l)} onDelete={(id) => void deleteModule(id)} title="接口模块" />
        <button onClick={() => { setSelectedModuleId(""); void loadItems(); }} className="mt-2 w-full text-center text-[11px] text-text-tertiary hover:text-accent">显示全部接口</button>
      </aside>

      <section className="flex-1 min-w-0 flex flex-col">
        {/* 工具栏 */}
        <div className="flex items-center justify-between mb-4 shrink-0">
          <div className="flex items-center gap-2">
            {/* 列表/详情切换 */}
            <div className="flex gap-1 mr-1">
              <button
                onClick={() => setViewMode("list")}
                className={`flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] transition-colors ${viewMode === "list" ? "bg-accent/10 text-accent font-medium" : "bg-bg-elevated text-text-tertiary hover:text-text"}`}
              >
                <List className="w-3.5 h-3.5" /> 列表
              </button>
              <button
                onClick={() => setViewMode("detail")}
                disabled={!activeId}
                className={`flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] transition-colors disabled:opacity-40 ${viewMode === "detail" ? "bg-accent/10 text-accent font-medium" : "bg-bg-elevated text-text-tertiary hover:text-text"}`}
              >
                <FileText className="w-3.5 h-3.5" /> 详情
              </button>
            </div>
            {viewMode === "list" && (
              <>
                <Select value={selectedModuleId} onChange={(e) => setSelectedModuleId(e.target.value)} className="!w-[180px]" aria-label="模块筛选">
                  <option value="">全部模块</option>
                  {modules.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </Select>
                <TextInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder="搜索接口名称/URL" className="!w-[260px]" />
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-text-tertiary">{selectedModuleName} · 共 {filteredItems.length} 条</span>
            {/* 全局调试环境：页面级选择一次，列表/详情所有接口共用（environments 表，与执行链路一致） */}
            <Select value={environmentId} onChange={(e) => setEnvironmentId(e.target.value)} className="!w-44" aria-label="全局调试环境" title="调试环境：发送时按该环境解析 baseUrl 与变量">
              <option value="">（未选环境）</option>
              {environments.map((env) => <option key={env.id} value={env.id}>{env.name}</option>)}
            </Select>
            <Button variant="secondary" onClick={() => void loadItems()} title="刷新" className="!py-1.5 !px-2.5"><RefreshCw className="w-3.5 h-3.5" /></Button>
            <ExportMenu projectId={projectId} onExported={() => void loadItems()} />
            <Button variant="secondary" onClick={() => setShowImport(true)} className="!py-1.5 !px-2.5"><Upload className="w-3.5 h-3.5" /> 导入文档</Button>
            <Button onClick={openNew} className="!py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 新建接口</Button>
          </div>
        </div>

        {viewMode === "list" ? (
          <DataTable
            columns={tableColumns}
            rows={filteredItems}
            pagination
            onRowClick={(row) => { setActiveId(row.id); setViewMode("detail"); }}
            rowActions={(row) => (
              <>
                <TextAction icon={<Sparkles className="w-3.5 h-3.5" />} label="AI 生成" onClick={() => openAiGenerate(row)} />
                <TextAction icon={<Pencil className="w-3.5 h-3.5" />} label="编辑" onClick={() => openEdit(row)} />
                <Popconfirm title="删除该接口定义？" okText="删除" onConfirm={() => void del(row)}>
                  <TextAction icon={<Trash2 className="w-3.5 h-3.5" />} label="删除" danger onClick={() => {}} />
                </Popconfirm>
              </>
            )}
            emptyText="暂无接口定义，点击「新建接口」开始"
          />
        ) : (
          draft ? (
            <InterfaceDetail
              projectId={projectId}
              modules={modules}
              environmentId={environmentId}
              draft={draft}
              onDraftChange={setDraft}
              onSave={() => void saveDetail()}
              saving={saving}
              interfaceId={activeId}
              onRun={runDetail}
            />
          ) : (
            <div className="flex-1 flex items-center justify-center text-xs text-text-tertiary">请从列表中选择一个接口</div>
          )
        )}
      </section>

      <Modal
        open={showForm}
        title={`${editing ? "编辑" : "新建"}接口定义`}
        onClose={() => setShowForm(false)}
        width="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowForm(false)}>取消</Button>
            <Button onClick={() => void save()} loading={saving}>保存</Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="名称"><TextInput value={form.name || ""} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="类型">
            <Select value={form.type || "http"} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              <option value="http">HTTP</option>
              <option value="sql">SQL</option>
            </Select>
          </Field>
          {form.type !== "sql" && <>
            <Field label="方法">
              <Select value={form.method || "GET"} onChange={(e) => setForm({ ...form, method: e.target.value })}>
                {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => <option key={m}>{m}</option>)}
              </Select>
            </Field>
            <Field label="URL"><TextInput value={form.url || ""} onChange={(e) => setForm({ ...form, url: e.target.value })} className="font-mono" /></Field>
          </>}
          {form.type === "sql" && <>
            <Field label="SQL 方法"><TextInput value={form.sqlMethod || ""} onChange={(e) => setForm({ ...form, sqlMethod: e.target.value })} /></Field>
            <Field label="SQL 语句"><TextArea value={form.sql || ""} onChange={(e) => setForm({ ...form, sql: e.target.value })} rows={2} /></Field>
          </>}
          <Field label="状态"><TextInput value={form.status || ""} onChange={(e) => setForm({ ...form, status: e.target.value })} /></Field>
          <Field label="所属模块" hint="留空为根级"><TextInput value={form.moduleId || ""} onChange={(e) => setForm({ ...form, moduleId: e.target.value })} className="font-mono" placeholder="留空为根级" /></Field>
          {["headers", "params", "pathParams", "body", "constraints"].map((k) => (
            <Field key={k} label={`${k}（JSON）`} className="col-span-2">
              <TextArea value={form[k] || ""} onChange={(e) => setForm({ ...form, [k]: e.target.value })} rows={2} />
            </Field>
          ))}
        </div>
      </Modal>
      <Modal
        open={!!aiTarget}
        title="AI 生成接口用例"
        onClose={() => setAiTarget(null)}
        width="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAiTarget(null)}>关闭</Button>
            <Button onClick={() => void generateAiCase()} loading={aiGenerating} disabled={aiGenerating}>
              <Sparkles className="w-3.5 h-3.5" /> {aiGenerating ? "生成并试跑中…" : "生成用例"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="rounded-lg border border-border/60 bg-bg-elevated/40 p-3 text-xs">
            <div className="font-medium text-text">{aiTarget?.name || "-"}</div>
            <div className="mt-1 font-mono text-text-tertiary">{aiTarget?.method} {aiTarget?.url}</div>
            <div className="mt-1.5 text-[11px] text-text-tertiary">
              AI 将据此生成用例并自动试跑，失败时最多修复 5 次；生成的用例可在「单接口用例」页签查看。
            </div>
          </div>
          <Field label="执行环境">
            <Select value={aiEnvId} onChange={(e) => setAiEnvId(e.target.value)}>
              <option value="">不指定环境</option>
              {environments.map((env) => <option key={env.id} value={env.id}>{env.name}</option>)}
            </Select>
          </Field>
          <Field label="补充要求" hint="可选，例如：断言状态码 201、提取 token 变量等">
            <TextArea value={aiHint} onChange={(e) => setAiHint(e.target.value)} rows={3} placeholder="描述用例需要覆盖的要点…" />
          </Field>
          {aiResult && (
            <div className={`rounded-lg border p-3 text-xs ${aiResult.finalStatus === "success" ? "border-success/30 bg-success/10 text-success" : "border-warning/30 bg-warning/10 text-warning"}`}>
              {aiResult.finalStatus === "success"
                ? `生成成功并通过试跑（共 ${aiResult.attempts} 次尝试）`
                : `已生成用例，但试跑未通过（${aiResult.finalStatus}，共 ${aiResult.attempts} 次尝试）。可到「单接口用例」页签手动调整。`}
            </div>
          )}
        </div>
      </Modal>
      <ImportDialog
        open={showImport}
        projectId={projectId}
        onClose={() => setShowImport(false)}
        onImported={() => { void loadModules(); void loadItems(); }}
      />
    </div>
  );
}
