import { useEffect, useState } from "react";
import { Play, RefreshCw } from "lucide-react";
import { autotestService } from "@/api/services";
import { Field, Select, Checkbox, Button } from "@/components/ui/Form";
import { toast } from "@/components/ui/Toast";
import type { ApiInterface, ApiTestcaseStep } from "@/types/autotest";

/** 页签 8：同步配置 — 选接口定义 + 选字段 → 显式同步到步骤快照 */
export default function SyncConfig({ projectId }: { projectId: string }) {
  const [interfaces, setInterfaces] = useState<ApiInterface[]>([]);
  const [steps, setSteps] = useState<ApiTestcaseStep[]>([]);
  const [interfaceId, setInterfaceId] = useState("");
  const [stepId, setStepId] = useState("");
  const [fields, setFields] = useState<string[]>(["method", "url"]);
  const [syncing, setSyncing] = useState(false);

  const load = async () => {
    const [iRes, sRes] = await Promise.all([
      autotestService.apiInterfaces.list({ projectId }),
      autotestService.apiTestcaseSteps.list({ projectId }),
    ]);
    if (iRes.ok) { setInterfaces(iRes.data.items); if (!interfaceId && iRes.data.items[0]) setInterfaceId(iRes.data.items[0].id); }
    if (sRes.ok) { setSteps(sRes.data.items); if (!stepId && sRes.data.items[0]) setStepId(sRes.data.items[0].id); }
  };
  useEffect(() => {
    setInterfaceId("");
    setStepId("");
    void load();
  }, [projectId]);

  const sync = async () => {
    if (!interfaceId) { toast.error("请选择源接口定义"); return; }
    if (!stepId) { toast.error("请选择目标步骤"); return; }
    setSyncing(true);
    try {
      const result = await autotestService.syncApiStep({ projectId, stepId, interfaceId, fields });
      if (!result.ok) { toast.error(result.error || "同步失败"); return; }
      toast.success("同步完成，已记录审计历史");
      void load();
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="h-full flex flex-col gap-3">
      <div className="rounded-lg border border-border/60 bg-bg-card p-4 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">显式同步：接口定义 → 步骤快照</h2>
          <Button variant="secondary" onClick={() => void load()} className="!py-1.5 !px-2.5"><RefreshCw className="w-3.5 h-3.5" /></Button>
        </div>
        <p className="text-[11px] text-text-tertiary">步骤保存独立快照；接口定义变更后不会自动覆盖，需在此显式选择字段同步（含审计历史）。</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="源接口定义">
            <Select value={interfaceId} onChange={(e) => setInterfaceId(e.target.value)}>
              {interfaces.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.method} {i.url})</option>)}
            </Select>
          </Field>
          <Field label="目标步骤">
            <Select value={stepId} onChange={(e) => setStepId(e.target.value)}>
              {steps.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.interfaceData?.method} {s.interfaceData?.url})</option>)}
            </Select>
          </Field>
        </div>
        <Field label="同步字段" hint="勾选需要从接口定义同步到步骤快照的字段">
          <div className="flex flex-wrap gap-3">
            {["method", "url", "headers", "params", "body"].map((f) => (
              <Checkbox
                key={f}
                label={f}
                checked={fields.includes(f)}
                onChange={(e) => setFields(e.target.checked ? [...fields, f] : fields.filter((x) => x !== f))}
              />
            ))}
          </div>
        </Field>
        <Button onClick={() => void sync()} loading={syncing}><Play className="w-3.5 h-3.5" /> {syncing ? "同步中…" : "执行同步"}</Button>
      </div>
    </div>
  );
}
