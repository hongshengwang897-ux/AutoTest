import { useEffect, useState } from "react";
import { Plus, Pencil, Trash2, RefreshCw, GripVertical } from "lucide-react";
import { wharttestService } from "@/api/services";
import { post, del } from "@/api/client";
import { API } from "@/api/endpoints";
import InterfaceDataEditor from "@/components/InterfaceDataEditor";
import { emptyInterfaceData, validateInterfaceData } from "@/components/InterfaceDataEditor";
import { confirmAction } from "@/components/ConfirmDialog";
import Modal from "@/components/ui/Modal";
import { PageHeader, Button } from "@/components/ui/Form";
import { toast } from "@/components/ui/Toast";
import type { ApiTestcase } from "@/types/wharttest";

/** 页签 3：场景用例 — 用例列表 + 步骤快照编辑（含排序） */
export default function ScenarioCases({ projectId }: { projectId: string }) {
  const [cases, setCases] = useState<ApiTestcase[]>([]);
  const [activeId, setActiveId] = useState("");
  const [steps, setSteps] = useState<any[]>([]);
  const [showEditor, setShowEditor] = useState(false);
  const [editorStep, setEditorStep] = useState<any | null>(null);
  const [editorValue, setEditorValue] = useState<any>(emptyInterfaceData());
  const [saving, setSaving] = useState(false);

  const loadCases = async () => {
    const res = await wharttestService.apiTestcases.list({ projectId });
    if (res.ok) { setCases(res.data.items); if (!activeId && res.data.items[0]) setActiveId(res.data.items[0].id); }
  };
  const loadSteps = async () => {
    if (!activeId) { setSteps([]); return; }
    const res = await fetch(`${API.wharttest.api.testcase(activeId)}/steps?projectId=${encodeURIComponent(projectId)}`);
    const data = await res.json();
    setSteps(data.items || []);
  };
  useEffect(() => { void loadCases(); }, [projectId]);
  useEffect(() => { void loadSteps(); }, [projectId, activeId]);

  const createCase = async () => {
    const name = window.prompt("场景用例名称");
    if (!name?.trim()) return;
    const res = await wharttestService.apiTestcases.create({ projectId, name: name.trim() });
    if (!res.ok) { toast.error(res.error || "创建失败"); return; }
    setActiveId(res.data.id); void loadCases();
  };
  const removeCase = async (id: string, name: string) => {
    if (!await confirmAction({ title: "删除场景用例？", message: `即将删除“${name}”及其全部步骤。`, confirmLabel: "确认删除" })) return;
    const res = await del(`${API.wharttest.api.testcase(id)}?projectId=${encodeURIComponent(projectId)}`);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    if (activeId === id) setActiveId("");
    void loadCases();
  };
  const openNewStep = () => { setEditorStep(null); setEditorValue(emptyInterfaceData()); setShowEditor(true); };
  const openEditStep = (s: any) => { setEditorStep(s); setEditorValue(s.interfaceData); setShowEditor(true); };
  const saveStep = async () => {
    const check = validateInterfaceData(editorValue);
    if (!check.ok) { toast.error(check.error || "校验失败"); return; }
    setSaving(true);
    try {
      if (editorStep) {
        const res = await post(`${API.wharttest.api.steps}/${editorStep.id}`, { projectId, interfaceData: editorValue });
        if (!res.ok) { toast.error(res.error || "保存失败"); return; }
      } else {
        const res = await post(`${API.wharttest.api.testcase(activeId)}/steps`, { projectId, name: editorValue.url || "步骤", interfaceData: editorValue });
        if (!res.ok) { toast.error(res.error || "添加失败"); return; }
      }
      setShowEditor(false); void loadSteps(); toast.success("已保存");
    } finally {
      setSaving(false);
    }
  };
  const removeStep = async (id: string) => {
    const res = await del(`${API.wharttest.api.steps}/${id}?projectId=${encodeURIComponent(projectId)}`);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    void loadSteps();
  };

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
              <button onClick={(e) => { e.stopPropagation(); void removeCase(c.id, c.name); }} className="hidden group-hover:block p-0.5 text-text-tertiary hover:text-danger"><Trash2 className="w-3 h-3" /></button>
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
        <div className="flex-1 min-h-0 overflow-auto space-y-2">
          {steps.map((s, i) => (
            <div key={s.id} className="rounded-lg border border-border/60 bg-bg-card px-3 py-2.5 flex items-center gap-3 transition-colors hover:bg-bg-elevated/40">
              <GripVertical className="w-3.5 h-3.5 text-text-tertiary opacity-50" />
              <span className="w-6 text-center text-[10px] text-text-tertiary">{i + 1}</span>
              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${s.interfaceData?.method === "GET" ? "text-success" : "text-accent-light"}`}>{s.interfaceData?.method || "GET"}</span>
              <span className="flex-1 truncate text-xs">{s.name}</span>
              <span className="font-mono text-[10px] text-text-tertiary max-w-48 truncate">{s.interfaceData?.url}</span>
              <button onClick={() => openEditStep(s)} className="p-1 text-text-tertiary hover:text-accent"><Pencil className="w-3.5 h-3.5" /></button>
              <button onClick={() => void removeStep(s.id)} className="p-1 text-text-tertiary hover:text-danger"><Trash2 className="w-3.5 h-3.5" /></button>
            </div>
          ))}
          {steps.length === 0 && activeId && <div className="py-10 text-center text-xs text-text-tertiary">暂无步骤，点击「添加步骤」</div>}
          {!activeId && <div className="py-10 text-center text-xs text-text-tertiary">请先在左侧选择或创建场景用例</div>}
        </div>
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
        <InterfaceDataEditor value={editorValue} onChange={setEditorValue} />
      </Modal>
    </div>
  );
}
