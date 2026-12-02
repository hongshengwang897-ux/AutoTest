import { useEffect, useState } from "react";
import { Plus, Trash2, RefreshCw } from "lucide-react";
import { wharttestService } from "@/api/services";
import { post, del } from "@/api/client";
import { API } from "@/api/endpoints";
import InterfaceDataEditor, { emptyInterfaceData } from "@/components/InterfaceDataEditor";
import type { ApiInterface, ApiInterfaceCase } from "@/types/wharttest";

/** 页签 2：接口用例 — 单接口用例（precondition + 唯一 main） */
export default function InterfaceCases({ projectId }: { projectId: string }) {
  const [interfaces, setInterfaces] = useState<ApiInterface[]>([]);
  const [cases, setCases] = useState<ApiInterfaceCase[]>([]);
  const [activeId, setActiveId] = useState("");
  const [steps, setSteps] = useState<any[]>([]);
  const [message, setMessage] = useState("");
  const flash = (t: string) => { setMessage(t); setTimeout(() => setMessage(""), 2500); };

  const load = async () => {
    const [iRes, cRes] = await Promise.all([
      wharttestService.apiInterfaces.list({ projectId }),
      wharttestService.apiInterfaceCases.list({ projectId }),
    ]);
    if (iRes.ok) setInterfaces(iRes.data.items);
    if (cRes.ok) { setCases(cRes.data.items); if (!activeId && cRes.data.items[0]) setActiveId(cRes.data.items[0].id); }
  };
  const loadSteps = async () => {
    if (!activeId) { setSteps([]); return; }
    const res = await fetch(`${API.wharttest.api.interfaceCases}/${activeId}/steps?projectId=${encodeURIComponent(projectId)}`);
    const data = await res.json();
    setSteps(data.items || []);
  };
  useEffect(() => { void load(); }, [projectId]);
  useEffect(() => { void loadSteps(); }, [projectId, activeId]);

  const createCase = async () => {
    const name = window.prompt("单接口用例名称");
    if (!name?.trim()) return;
    const ifaceId = interfaces[0]?.id || "";
    const res = await wharttestService.apiInterfaceCases.create({ projectId, name: name.trim(), interfaceId: ifaceId });
    if (!res.ok) { flash(res.error || "创建失败"); return; }
    setActiveId(res.data.id);
    // 自动创建唯一 main 步骤（快照来自接口定义）
    const iface = interfaces.find((i) => i.id === ifaceId);
    if (iface) {
      await post(`${API.wharttest.api.interfaceCases}/${res.data.id}/steps`, {
        projectId, role: "main", originInterfaceId: iface.id,
        interfaceData: { method: iface.method, url: iface.url, headers: iface.headers, params: iface.params, body: iface.body, extract: [], variables: {}, validators: [], setupHooks: [], teardownHooks: [], fileIds: [] },
      });
    }
    void load(); void loadSteps();
  };
  const addPrecondition = async () => {
    if (!activeId) return;
    const res = await post(`${API.wharttest.api.interfaceCases}/${activeId}/steps`, { projectId, role: "precondition", interfaceData: emptyInterfaceData() });
    if (!res.ok) { flash(res.error || "添加失败"); return; }
    void loadSteps();
  };
  const removeCase = async (id: string, name: string) => {
    const res = await del(`${API.wharttest.api.interfaceCases}/${id}?projectId=${encodeURIComponent(projectId)}`);
    if (!res.ok) { flash(res.error || "删除失败"); return; }
    if (activeId === id) setActiveId("");
    void load();
  };
  const removeStep = async (id: string) => {
    const step = steps.find((s) => s.id === id);
    if (step?.role === "main") { flash("main 步骤不可删除，只能编辑"); return; }
    const res = await del(`${API.wharttest.api.interfaceStep(id)}?projectId=${encodeURIComponent(projectId)}`);
    if (!res.ok) { flash(res.error || "删除失败"); return; }
    void loadSteps();
  };

  return (
    <div className="h-full flex gap-3">
      {message && <div className="fixed bottom-4 right-4 z-50 px-4 py-2 rounded border border-accent/40 bg-bg-card text-sm shadow-xl">{message}</div>}
      <aside className="w-60 shrink-0 rounded-lg border border-border/60 bg-bg-card p-2 flex flex-col">
        <div className="flex items-center justify-between px-1 py-1">
          <span className="text-xs font-semibold">单接口用例 ({cases.length})</span>
          <button onClick={() => void createCase()} className="p-1 text-text-tertiary hover:text-accent" title="新建"><Plus className="w-3.5 h-3.5" /></button>
        </div>
        <div className="flex-1 overflow-auto">
          {cases.map((c) => (
            <div key={c.id} className={`group flex items-center rounded px-2 py-1.5 cursor-pointer text-xs ${activeId === c.id ? "bg-accent/10 text-accent" : "hover:bg-bg-elevated"}`} onClick={() => setActiveId(c.id)}>
              <span className="flex-1 truncate">{c.name}</span>
              <button onClick={(e) => { e.stopPropagation(); void removeCase(c.id, c.name); }} className="hidden group-hover:block p-0.5 text-text-tertiary hover:text-danger"><Trash2 className="w-3 h-3" /></button>
            </div>
          ))}
        </div>
      </aside>
      <section className="flex-1 min-w-0 flex flex-col">
        <div className="flex items-center justify-between mb-3 shrink-0">
          <h2 className="text-sm font-semibold">步骤（precondition + 唯一 main）</h2>
          <div className="flex gap-2">
            <button onClick={() => void loadSteps()} className="btn-secondary !py-1.5 !px-2.5"><RefreshCw className="w-3.5 h-3.5" /></button>
            <button onClick={() => void addPrecondition()} disabled={!activeId} className="btn-secondary !py-1.5 !px-2.5 disabled:opacity-50"><Plus className="w-3.5 h-3.5" /> 加前置步骤</button>
          </div>
        </div>
        <div className="flex-1 min-h-0 overflow-auto space-y-2">
          {steps.map((s, i) => (
            <div key={s.id} className={`rounded-lg border bg-bg-card px-3 py-2.5 flex items-center gap-3 ${s.role === "main" ? "border-accent/40" : "border-border/60"}`}>
              <span className="w-6 text-center text-[10px] text-text-tertiary">{i + 1}</span>
              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${s.role === "main" ? "bg-accent/15 text-accent" : "bg-bg-elevated text-text-secondary"}`}>{s.role === "main" ? "MAIN" : "PRE"}</span>
              <span className={`text-[10px] font-bold ${s.interfaceData?.method === "GET" ? "text-success" : "text-accent-light"}`}>{s.interfaceData?.method || "GET"}</span>
              <span className="flex-1 truncate text-xs font-mono">{s.interfaceData?.url || "（未配置 URL）"}</span>
              {s.role !== "main" && <button onClick={() => void removeStep(s.id)} className="p-1 text-text-tertiary hover:text-danger"><Trash2 className="w-3.5 h-3.5" /></button>}
            </div>
          ))}
          {steps.length === 0 && activeId && <div className="py-10 text-center text-xs text-text-tertiary">暂无步骤（main 步骤在创建用例时自动生成）</div>}
          {!activeId && <div className="py-10 text-center text-xs text-text-tertiary">请先选择或创建单接口用例</div>}
        </div>
      </section>
    </div>
  );
}
