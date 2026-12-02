import { useEffect, useState } from "react";
import { Play, RefreshCw } from "lucide-react";
import { post } from "@/api/client";
import { API } from "@/api/endpoints";
import { wharttestService } from "@/api/services";
import type { ApiInterface, ApiTestcaseStep } from "@/types/wharttest";

/** 页签 8：同步配置 — 选接口定义 + 选字段 → 显式同步到步骤快照 */
export default function SyncConfig({ projectId }: { projectId: string }) {
  const [interfaces, setInterfaces] = useState<ApiInterface[]>([]);
  const [steps, setSteps] = useState<ApiTestcaseStep[]>([]);
  const [interfaceId, setInterfaceId] = useState("");
  const [stepId, setStepId] = useState("");
  const [fields, setFields] = useState<string[]>(["method", "url"]);
  const [message, setMessage] = useState("");
  const flash = (t: string) => { setMessage(t); setTimeout(() => setMessage(""), 2500); };

  const load = async () => {
    const [iRes, sRes] = await Promise.all([
      wharttestService.apiInterfaces.list({ projectId }),
      wharttestService.apiTestcaseSteps.list({ projectId }),
    ]);
    if (iRes.ok) { setInterfaces(iRes.data.items); if (!interfaceId && iRes.data.items[0]) setInterfaceId(iRes.data.items[0].id); }
    if (sRes.ok) { setSteps(sRes.data.items); if (!stepId && sRes.data.items[0]) setStepId(sRes.data.items[0].id); }
  };
  useEffect(() => { void load(); }, [projectId]);

  const sync = async () => {
    if (!stepId) { flash("请选择目标步骤"); return; }
    const result = await post(API.wharttest.api.sync, { projectId, stepId, fields });
    if (!result.ok) { flash(result.error || "同步失败"); return; }
    flash("同步完成，已记录审计历史");
    void load();
  };

  return (
    <div className="h-full flex flex-col gap-3">
      {message && <div className="fixed bottom-4 right-4 z-50 px-4 py-2 rounded border border-accent/40 bg-bg-card text-sm shadow-xl">{message}</div>}
      <div className="rounded-lg border border-border/60 bg-bg-card p-4 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">显式同步：接口定义 → 步骤快照</h2>
          <button onClick={() => void load()} className="btn-secondary !py-1.5 !px-2.5"><RefreshCw className="w-3.5 h-3.5" /></button>
        </div>
        <p className="text-[11px] text-text-tertiary">步骤保存独立快照；接口定义变更后不会自动覆盖，需在此显式选择字段同步（含审计历史）。</p>
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className="block text-xs text-text-secondary mb-1">源接口定义</span>
            <select value={interfaceId} onChange={(e) => setInterfaceId(e.target.value)} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none">
              {interfaces.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.method} {i.url})</option>)}
            </select>
          </label>
          <label className="block"><span className="block text-xs text-text-secondary mb-1">目标步骤</span>
            <select value={stepId} onChange={(e) => setStepId(e.target.value)} className="w-full bg-bg-elevated border border-border/60 rounded px-3 py-2 text-xs outline-none">
              {steps.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.interfaceData?.method} {s.interfaceData?.url})</option>)}
            </select>
          </label>
        </div>
        <div>
          <span className="block text-xs text-text-secondary mb-2">同步字段</span>
          <div className="flex flex-wrap gap-3">
            {["method", "url", "headers", "params", "body"].map((f) => (
              <label key={f} className="flex items-center gap-1.5 text-xs">
                <input type="checkbox" checked={fields.includes(f)} onChange={(e) => setFields(e.target.checked ? [...fields, f] : fields.filter((x) => x !== f))} className="accent-accent" />
                {f}
              </label>
            ))}
          </div>
        </div>
        <button onClick={() => void sync()} className="btn-primary !py-1.5"><Play className="w-3.5 h-3.5" /> 执行同步</button>
      </div>
    </div>
  );
}
