import { useEffect, useState } from "react";
import { Plus, Trash2, RefreshCw, Sparkles, Pencil } from "lucide-react";
import { autotestService } from "@/api/services";
import { post, put, del } from "@/api/client";
import { API } from "@/api/endpoints";
// FIX-B6 复用 InterfaceDataEditor 编辑前置/附加步骤的 interface_data（只 import，不改其文件）
import InterfaceDataEditor, { emptyInterfaceData, validateInterfaceData } from "@/components/InterfaceDataEditor";
import Popconfirm from "@/components/ui/Popconfirm";
import { TextAction, Tag } from "@/components/ui/DataTable";
import Modal from "@/components/ui/Modal";
import { PageHeader, Button, Field, Select, TextInput } from "@/components/ui/Form";
import { toast } from "@/components/ui/Toast";
import AiGenerateCasesModal from "./AiGenerateCasesModal";
import type { ApiInterface, ApiInterfaceCase, InterfaceData } from "@/types/autotest";

/** 页签 2：接口用例 — 单接口用例（precondition + 唯一 main） */
export default function InterfaceCases({ projectId }: { projectId: string }) {
  const [interfaces, setInterfaces] = useState<ApiInterface[]>([]);
  const [cases, setCases] = useState<ApiInterfaceCase[]>([]);
  const [activeId, setActiveId] = useState("");
  const [steps, setSteps] = useState<any[]>([]);
  const [showAiGenerate, setShowAiGenerate] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createInterfaceId, setCreateInterfaceId] = useState("");
  // FIX-B6 前置/附加步骤编辑状态：当前编辑的步骤行 + 编辑器中的 interface_data 快照
  const [editingStep, setEditingStep] = useState<any | null>(null);
  const [editingData, setEditingData] = useState<InterfaceData | null>(null);

  const load = async () => {
    const [iRes, cRes] = await Promise.all([
      autotestService.apiInterfaces.list({ projectId }),
      autotestService.apiInterfaceCases.list({ projectId }),
    ]);
    if (iRes.ok) setInterfaces(iRes.data.items);
    if (cRes.ok) { setCases(cRes.data.items); if (!activeId && cRes.data.items[0]) setActiveId(cRes.data.items[0].id); }
  };
  const loadSteps = async () => {
    if (!activeId) { setSteps([]); return; }
    try {
      const res = await fetch(`${API.autotest.api.interfaceCases}/${activeId}/steps?projectId=${encodeURIComponent(projectId)}`);
      if (!res.ok) {
        let detail = `HTTP ${res.status}`;
        try { detail = (await res.json())?.error || detail; } catch { /* 保留 HTTP 状态码提示 */ }
        throw new Error(detail);
      }
      const data = await res.json();
      setSteps(data.items || []);
    } catch (err: any) {
      setSteps([]);
      toast.error(err?.message || "加载步骤失败");
    }
  };
  useEffect(() => {
    setActiveId("");
    setSteps([]);
    void load();
  }, [projectId]);
  useEffect(() => { void loadSteps(); }, [projectId, activeId]);

  const openCreateCase = () => {
    if (!interfaces.length) { toast.warning("请先创建至少一个接口定义"); return; }
    setCreateName("");
    setCreateInterfaceId(interfaces[0]?.id || "");
    setShowCreate(true);
  };
  const createCase = async () => {
    const name = createName.trim();
    const ifaceId = createInterfaceId;
    if (!name) { toast.warning("请输入用例名称"); return; }
    if (!ifaceId) { toast.warning("请选择目标接口"); return; }
    const res = await autotestService.apiInterfaceCases.create({ projectId, name, interfaceId: ifaceId });
    if (!res.ok) { toast.error(res.error || "创建失败"); return; }
    setActiveId(res.data.id);
    setShowCreate(false);
    // 自动创建唯一 main 步骤（快照来自接口定义）
    const iface = interfaces.find((i) => i.id === ifaceId);
    if (iface) {
      const stepRes = await post(`${API.autotest.api.interfaceCases}/${res.data.id}/steps`, {
        projectId, role: "main", originInterfaceId: iface.id,
        interfaceData: { method: iface.method, url: iface.url, headers: iface.headers, params: iface.params, body: iface.body, extract: [], variables: {}, validators: [], setupHooks: [], teardownHooks: [], fileIds: [] },
      });
      if (!stepRes.ok) { toast.error(stepRes.error || "创建主步骤失败"); return; }
    }
    void load(); void loadSteps();
  };
  const addPrecondition = async () => {
    if (!activeId) return;
    const res = await post(`${API.autotest.api.interfaceCases}/${activeId}/steps`, { projectId, role: "precondition", interfaceData: emptyInterfaceData() });
    if (!res.ok) { toast.error(res.error || "添加失败"); return; }
    void loadSteps();
  };
  const removeCase = async (id: string, name: string) => {
    const res = await del(`${API.autotest.api.interfaceCases}/${id}?projectId=${encodeURIComponent(projectId)}`);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    if (activeId === id) setActiveId("");
    void load();
  };
  const removeStep = async (id: string) => {
    const step = steps.find((s) => s.id === id);
    if (step?.role === "main") { toast.warning("main 步骤不可删除，只能编辑"); return; }
    const res = await del(`${API.autotest.api.interfaceStep(id)}?projectId=${encodeURIComponent(projectId)}`);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    void loadSteps();
  };

  // ── FIX-B6 前置/附加步骤编辑 ──
  /** 打开编辑：把步骤的 interface_data（method/url/headers/body 等）带入编辑器；
   * 空快照（新加前置步骤）时以 emptyInterfaceData 兜底，编辑器初始为空表单。 */
  const openEditStep = (step: any) => {
    setEditingStep(step);
    setEditingData({ ...emptyInterfaceData(), ...(step?.interfaceData || {}) });
  };
  /** 关闭编辑弹窗（取消/保存后共用，避免残留旧快照） */
  const closeStepEdit = () => { setEditingStep(null); setEditingData(null); };
  /** 保存回步骤：调用既有步骤更新接口 PUT /interface-steps/:id（与 ScenarioCases 保存步骤同一契约）。
   * main 步骤不提供编辑入口，保持原行为不变。 */
  const saveStepEdit = async () => {
    if (!editingStep || !editingData) return;
    const check = validateInterfaceData(editingData);
    if (!check.ok) { toast.error(check.error || "校验失败"); return; }
    const res = await put(API.autotest.api.interfaceStep(editingStep.id), { projectId, interfaceData: editingData });
    if (!res.ok) { toast.error(res.error || "保存失败"); return; }
    toast.success("步骤已保存");
    closeStepEdit();
    void loadSteps();
  };

  return (
    <div className="h-full flex gap-3">
      <aside className="w-60 shrink-0 rounded-lg border border-border/60 bg-bg-card p-2 flex flex-col">
        <div className="flex items-center justify-between px-1 py-1">
          <span className="text-xs font-semibold">单接口用例 ({cases.length})</span>
          <div className="flex items-center gap-0.5">
            <button onClick={() => setShowAiGenerate(true)} className="p-1 text-text-tertiary hover:text-accent" title="AI 批量生成接口测试用例"><Sparkles className="w-3.5 h-3.5" /></button>
            <button onClick={openCreateCase} className="p-1 text-text-tertiary hover:text-accent" title="新建"><Plus className="w-3.5 h-3.5" /></button>
          </div>
        </div>
        <div className="flex-1 overflow-auto space-y-0.5">
          {cases.map((c) => (
            <div key={c.id} className={`group flex items-center rounded px-2 py-1.5 cursor-pointer text-xs transition-colors ${activeId === c.id ? "bg-accent/10 text-accent" : "hover:bg-bg-elevated"}`} onClick={() => setActiveId(c.id)}>
              <span className="flex-1 truncate">{c.name}</span>
              <Popconfirm title={`删除用例“${c.name}”？`} okText="删除" onConfirm={() => void removeCase(c.id, c.name)}>
                <button className="hidden group-hover:block p-0.5 text-text-tertiary hover:text-danger" title="删除"><Trash2 className="w-3 h-3" /></button>
              </Popconfirm>
            </div>
          ))}
        </div>
      </aside>
      <section className="flex-1 min-w-0 flex flex-col">
        <PageHeader
          title="步骤（precondition + 唯一 main）"
          actions={
            <>
              <Button variant="secondary" onClick={() => void loadSteps()} className="!py-1.5 !px-2.5"><RefreshCw className="w-3.5 h-3.5" /></Button>
              <Button variant="secondary" onClick={() => void addPrecondition()} disabled={!activeId} className="!py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 加前置步骤</Button>
            </>
          }
        />
        <div className="flex-1 min-h-0 overflow-auto space-y-2">
          {steps.map((s, i) => (
            <div key={s.id} className={`rounded-lg border bg-bg-card px-3 py-2.5 flex items-center gap-3 transition-colors hover:bg-bg-elevated/40 ${s.role === "main" ? "border-accent/40" : "border-border/60"}`}>
              <span className="w-6 text-center text-[10px] text-text-tertiary">{i + 1}</span>
              <Tag color={s.role === "main" ? "blue" : "gray"}>{s.role === "main" ? "MAIN" : "PRE"}</Tag>
              <span className="text-[10px] font-bold font-mono text-accent">{s.interfaceData?.method || "GET"}</span>
              <span title={s.interfaceData?.url} className="flex-1 truncate text-xs font-mono text-accent">{s.interfaceData?.url || <span className="text-text-tertiary">（未配置 URL）</span>}</span>
              {s.role !== "main" && (
                <>
                  {/* FIX-B6 前置/附加步骤编辑入口：复用 InterfaceDataEditor 编辑步骤快照 */}
                  <TextAction icon={<Pencil className="w-3.5 h-3.5" />} label="编辑" onClick={() => openEditStep(s)} />
                  <Popconfirm title="删除该前置步骤？" okText="删除" onConfirm={() => void removeStep(s.id)}>
                    <TextAction icon={<Trash2 className="w-3.5 h-3.5" />} label="删除" danger onClick={() => {}} />
                  </Popconfirm>
                </>
              )}
              {s.role === "main" && <TextAction icon={<Trash2 className="w-3.5 h-3.5" />} label="删除" danger title="main 步骤不可删除" onClick={() => toast.warning("main 步骤不可删除，只能编辑")} />}
            </div>
          ))}
          {steps.length === 0 && activeId && <div className="py-10 text-center text-xs text-text-tertiary">暂无步骤（main 步骤在创建用例时自动生成）</div>}
          {!activeId && <div className="py-10 text-center text-xs text-text-tertiary">请先选择或创建单接口用例</div>}
        </div>
      </section>
      <Modal open={showCreate} title="新建单接口用例" onClose={() => setShowCreate(false)}
        footer={<><Button variant="secondary" onClick={() => setShowCreate(false)}>取消</Button><Button onClick={() => void createCase()}>创建</Button></>}>
        <div className="space-y-3">
          <Field label="用例名称" required><TextInput value={createName} onChange={(e) => setCreateName(e.target.value)} placeholder="输入单接口用例名称" /></Field>
          <Field label="目标接口" required>
            <Select value={createInterfaceId} onChange={(e) => setCreateInterfaceId(e.target.value)}>
              <option value="">请选择接口</option>
              {interfaces.map((item) => <option key={item.id} value={item.id}>{item.name}（{item.method} {item.url}）</option>)}
            </Select>
          </Field>
        </div>
      </Modal>
      {/* FIX-B6 前置/附加步骤编辑弹窗：复用 InterfaceDataEditor（method/url/headers/params/body/提取/断言/hooks） */}
      <Modal
        open={!!editingStep}
        title="编辑前置步骤"
        onClose={closeStepEdit}
        width="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={closeStepEdit}>取消</Button>
            <Button onClick={() => void saveStepEdit()}>保存</Button>
          </>
        }
      >
        {editingData && <InterfaceDataEditor value={editingData} onChange={setEditingData} />}
      </Modal>
      <AiGenerateCasesModal
        open={showAiGenerate}
        projectId={projectId}
        onClose={() => setShowAiGenerate(false)}
        onGenerated={() => { setActiveId(""); void load(); }}
      />
    </div>
  );
}
