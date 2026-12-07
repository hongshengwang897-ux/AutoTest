import { useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw } from "lucide-react";
import { autotestService } from "@/api/services";
import { post, put, del } from "@/api/client";
import { API } from "@/api/endpoints";
import InterfaceDataEditor from "@/components/InterfaceDataEditor";
import { emptyInterfaceData, validateInterfaceData } from "@/components/InterfaceDataEditor";
import Modal from "@/components/ui/Modal";
import DataTable, { TextAction, Tag, type Column } from "@/components/ui/DataTable";
import Popconfirm from "@/components/ui/Popconfirm";
import { PageHeader, Button, Field, Select } from "@/components/ui/Form";
import { toast } from "@/components/ui/Toast";
import { promptAction } from "@/components/PromptDialog";
import type { ApiTestcase } from "@/types/autotest";

/** 页签 3：场景用例 — 用例列表 + 步骤快照编辑（含排序） */
export default function ScenarioCases({ projectId }: { projectId: string }) {
  const [cases, setCases] = useState<ApiTestcase[]>([]);
  const [activeId, setActiveId] = useState("");
  const [steps, setSteps] = useState<any[]>([]);
  const [showEditor, setShowEditor] = useState(false);
  const [editorStep, setEditorStep] = useState<any | null>(null);
  const [editorValue, setEditorValue] = useState<any>(emptyInterfaceData());
  const [saving, setSaving] = useState(false);
  const [interfaces, setInterfaces] = useState<any[]>([]);
  const [originInterfaceId, setOriginInterfaceId] = useState("");

  const loadCases = async () => {
    const res = await autotestService.apiTestcases.list({ projectId });
    if (res.ok) { setCases(res.data.items); if (!activeId && res.data.items[0]) setActiveId(res.data.items[0].id); }
    else toast.error(res.error || "加载场景用例失败");
  };
  const loadInterfaces = async () => {
    const res = await autotestService.apiInterfaces.list({ projectId });
    if (res.ok) setInterfaces(res.data.items);
    else toast.error(res.error || "加载接口失败");
  };
  const loadSteps = async () => {
    if (!activeId) { setSteps([]); return; }
    try {
      const res = await fetch(`${API.autotest.api.testcase(activeId)}/steps?projectId=${encodeURIComponent(projectId)}`);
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
    setShowEditor(false);
    setOriginInterfaceId("");
    void loadCases();
    void loadInterfaces();
  }, [projectId]);
  useEffect(() => { void loadSteps(); }, [projectId, activeId]);

  const createCase = async () => {
    const name = await promptAction({ title: "新建场景用例", label: "用例名称", placeholder: "输入场景用例名称" });
    if (!name?.trim()) return;
    const res = await autotestService.apiTestcases.create({ projectId, name: name.trim() });
    if (!res.ok) { toast.error(res.error || "创建失败"); return; }
    setActiveId(res.data.id); void loadCases();
  };
  const removeCase = async (id: string, name: string) => {
    const res = await del(`${API.autotest.api.testcase(id)}?projectId=${encodeURIComponent(projectId)}`);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    if (activeId === id) setActiveId("");
    void loadCases();
  };
  const openNewStep = () => { setEditorStep(null); setOriginInterfaceId(interfaces[0]?.id || ""); setEditorValue(emptyInterfaceData()); setShowEditor(true); };
  const openEditStep = (s: any) => { setEditorStep(s); setOriginInterfaceId(s.originInterfaceId || ""); setEditorValue(s.interfaceData); setShowEditor(true); };
  const saveStep = async () => {
    const check = validateInterfaceData(editorValue);
    if (!check.ok) { toast.error(check.error || "校验失败"); return; }
    setSaving(true);
    try {
      if (editorStep) {
        if (!originInterfaceId) { toast.warning("请选择源接口定义"); return; }
        const res = await put(`${API.autotest.api.steps}/${editorStep.id}`, { projectId, interfaceData: editorValue, originInterfaceId });
        if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      } else {
        if (!originInterfaceId) { toast.warning("请选择源接口定义"); return; }
        const res = await post(`${API.autotest.api.testcase(activeId)}/steps`, { projectId, name: editorValue.url || "步骤", originInterfaceId, interfaceData: editorValue });
        if (!res.ok) { toast.error(res.error || "添加失败"); return; }
      }
      setShowEditor(false); void loadSteps(); toast.success("已保存");
    } finally {
      setSaving(false);
    }
  };
  const removeStep = async (id: string) => {
    const res = await del(`${API.autotest.api.steps}/${id}?projectId=${encodeURIComponent(projectId)}`);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    void loadSteps();
  };

  const stepColumns: Column<any>[] = [
    { key: "stepOrder", title: "排序", width: "w-16", render: (s) => <span className="text-text-tertiary">{s.stepOrder ?? "—"}</span> },
    { key: "method", title: "方法", width: "w-20", render: (s) => <Tag color={s.interfaceData?.method === "GET" ? "green" : "blue"}>{s.interfaceData?.method || "GET"}</Tag> },
    { key: "name", title: "名称", render: (s) => s.name || "-" },
    {
      key: "url", title: "URL",
      render: (s) => {
        const val = s.interfaceData?.url;
        if (!val) return <span className="text-text-tertiary">-</span>;
        return <span title={val} className="block max-w-xs truncate font-mono text-accent">{val}</span>;
      },
    },
  ];

  return (
    <div className="h-full flex gap-3">
      <aside className="w-60 shrink-0 rounded-lg border border-border/60 bg-bg-card p-2 flex flex-col">
        <div className="flex items-center justify-between px-1 py-1">
          <span className="text-xs font-semibold">场景用例 ({cases.length})</span>
          <button onClick={() => void createCase()} className="p-1 text-text-tertiary hover:text-accent" title="新建"><Plus className="w-3.5 h-3.5" /></button>
        </div>
        <div className="flex-1 overflow-auto space-y-0.5">
          {cases.map((c) => (
            <div key={c.id} className={`group flex items-center rounded px-2 py-1.5 cursor-pointer text-xs transition-colors ${activeId === c.id ? "bg-accent/10 text-accent" : "hover:bg-bg-elevated"}`} onClick={() => setActiveId(c.id)}>
              <span className="flex-1 truncate">{c.name}</span>
              <span className="text-[10px] text-text-tertiary">{c.priority}</span>
              <Popconfirm title={`删除用例“${c.name}”及其全部步骤？`} okText="删除" onConfirm={() => void removeCase(c.id, c.name)}>
                <button onClick={(e) => e.stopPropagation()} className="hidden group-hover:block p-0.5 text-text-tertiary hover:text-danger" title="删除"><Trash2 className="w-3 h-3" /></button>
              </Popconfirm>
            </div>
          ))}
        </div>
      </aside>
      <section className="flex-1 min-w-0 flex flex-col">
        <PageHeader
          title="步骤"
          count={steps.length}
          actions={
            <>
              <Button variant="secondary" onClick={() => void loadSteps()} className="!py-1.5 !px-2.5"><RefreshCw className="w-3.5 h-3.5" /></Button>
              <Button onClick={openNewStep} disabled={!activeId} className="!py-1.5 !px-2.5"><Plus className="w-3.5 h-3.5" /> 添加步骤</Button>
            </>
          }
        />
        <DataTable
          columns={stepColumns}
          rows={steps}
          pagination
          emptyText={activeId ? "暂无步骤，点击「添加步骤」" : "请先在左侧选择或创建场景用例"}
          rowActions={(s) => (
            <>
              <TextAction icon={<Pencil className="w-3.5 h-3.5" />} label="编辑" onClick={() => openEditStep(s)} />
              <Popconfirm title="删除该步骤？" okText="删除" onConfirm={() => void removeStep(s.id)}>
                <TextAction icon={<Trash2 className="w-3.5 h-3.5" />} label="删除" danger onClick={() => {}} />
              </Popconfirm>
            </>
          )}
        />
      </section>

      <Modal
        open={showEditor}
        title={editorStep ? "编辑步骤" : "添加步骤"}
        onClose={() => setShowEditor(false)}
        width="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowEditor(false)}>取消</Button>
            <Button onClick={() => void saveStep()} loading={saving}>保存</Button>
          </>
        }
      >
        <div className="mb-3">
          <Field label="源接口定义" required hint="用于后续同步接口定义到步骤快照">
            <Select value={originInterfaceId} onChange={(e) => setOriginInterfaceId(e.target.value)}>
              <option value="">请选择接口</option>
              {interfaces.map((item) => <option key={item.id} value={item.id}>{item.name}（{item.method} {item.url}）</option>)}
            </Select>
          </Field>
        </div>
        <InterfaceDataEditor value={editorValue} onChange={setEditorValue} />
      </Modal>
    </div>
  );
}
