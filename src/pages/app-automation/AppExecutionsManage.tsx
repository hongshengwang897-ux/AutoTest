import { useCallback, useEffect, useState } from "react";
import { RefreshCw, CheckCircle2, XCircle, MinusCircle, AlertCircle } from "lucide-react";
import { autotestService } from "@/api/services";
import { toast } from "@/components/ui/Toast";
import Modal from "@/components/ui/Modal";
import DataTable, { Tag, TextAction, type Column } from "@/components/ui/DataTable";
import { Button, PageHeader } from "@/components/ui/Form";
import type { AppExecution, AppTestcase, AppDevice } from "@/types/autotest";

const STEP_ICON: Record<string, typeof CheckCircle2> = {
  success: CheckCircle2, failed: XCircle, error: AlertCircle, skipped: MinusCircle,
};
const STEP_COLOR: Record<string, string> = {
  success: "text-success", failed: "text-danger", error: "text-danger", skipped: "text-text-tertiary",
};

/** APP 自动化 — 执行记录（含步骤明细与日志） */
export default function AppExecutionsManage({ projectId }: { projectId: string }) {
  const [items, setItems] = useState<AppExecution[]>([]);
  const [cases, setCases] = useState<AppTestcase[]>([]);
  const [devices, setDevices] = useState<AppDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<AppExecution | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await autotestService.appAutomation.executions.list({ projectId });
    if (res.ok) setItems(res.data.items || []);
    else toast.error(res.error || "加载执行记录失败");
    setLoading(false);
  }, [projectId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    void autotestService.appAutomation.testcases.list({ projectId }).then((r) => {
      if (r.ok) setCases(r.data.items || []);
    });
    void autotestService.appAutomation.devices.list(projectId).then((r) => {
      if (r.ok) setDevices(r.data.items || []);
    });
  }, [projectId]);

  const columns: Column<AppExecution>[] = [
    {
      key: "testcaseId", title: "用例",
      render: (r) => {
        const c = cases.find((x) => x.id === r.testcaseId);
        return <span className="font-medium">{c?.name || r.testcaseId || "—"}</span>;
      },
    },
    {
      key: "deviceId", title: "设备", align: "center",
      render: (r) => {
        const d = devices.find((x) => x.id === r.deviceId);
        return <span className="text-xs">{d?.name || "—"}</span>;
      },
    },
    {
      key: "status", title: "结果", align: "center",
      render: (r) => {
        // FIX-C8: 演练（dry-run）记录 status=skipped → 灰色「演练（未连设备）」徽标，与成功/失败区分
        const st = String(r.status);
        if (st === "skipped") return <Tag color="gray">演练（未连设备）</Tag>;
        return <Tag color={st === "success" ? "green" : st === "failed" ? "red" : "gray"}>
          {st === "success" ? "成功" : st === "failed" ? "失败" : "进行中"}
        </Tag>;
      },
    },
    {
      key: "steps", title: "步骤", align: "center",
      render: (r) => {
        // FIX-C8: 通过数统计排除 skipped（演练断言步骤），避免演练记录虚增通过率
        const all = r.stepResults || [];
        const total = all.filter((s) => s.status !== "skipped").length;
        const failed = all.filter((s) => s.status === "failed" || s.status === "error").length || 0;
        return <span className="text-xs tabular-nums">{total - failed}/{total}</span>;
      },
    },
    {
      key: "duration", title: "耗时", align: "center",
      render: (r) => <span className="text-xs tabular-nums">{r.duration ? `${r.duration} ms` : "—"}</span>,
    },
    {
      key: "startTime", title: "开始时间", align: "center",
      render: (r) => <span className="text-[11px] text-text-tertiary">{r.startTime ? new Date(r.startTime).toLocaleString("zh-CN", { hour12: false }) : "—"}</span>,
    },
  ];

  return (
    <div className="h-full flex flex-col">
      <PageHeader
        title="执行记录"
        count={items.length}
        actions={
          <Button variant="secondary" onClick={() => void load()} className="!py-1.5 !px-2.5" title="刷新">
            <RefreshCw className="w-3.5 h-3.5" />
          </Button>
        }
      />

      <DataTable
        columns={columns}
        rows={items}
        loading={loading}
        emptyText="暂无执行记录"
        emptyHint="在「APP 测试用例」页执行用例后在此查看"
        onRowClick={(row) => setDetail(row)}
        rowActions={(row) => (
          <>
            <TextAction label="详情" onClick={() => setDetail(row)} />
          </>
        )}
      />

      <Modal
        open={!!detail}
        title="执行详情"
        onClose={() => setDetail(null)}
        width="max-w-3xl"
        footer={<Button variant="secondary" onClick={() => setDetail(null)}>关闭</Button>}
      >
        {detail && (
          <div className="space-y-3">
            <div className="grid grid-cols-4 gap-3 text-xs">
              <div>
                <div className="text-text-tertiary">用例</div>
                <div className="mt-0.5 font-medium">{cases.find((c) => c.id === detail.testcaseId)?.name || "—"}</div>
              </div>
              <div>
                <div className="text-text-tertiary">设备</div>
                <div className="mt-0.5 font-medium">{devices.find((d) => d.id === detail.deviceId)?.name || "—"}</div>
              </div>
              <div>
                <div className="text-text-tertiary">结果</div>
                <div className="mt-0.5 font-medium">
                  {/* FIX-C8: 详情同样区分演练（skipped）记录 */}
                  {String(detail.status) === "skipped" ? "演练（未连设备）" : String(detail.status) === "success" ? "成功" : String(detail.status) === "failed" ? "失败" : "进行中"}
                </div>
              </div>
              <div>
                <div className="text-text-tertiary">耗时</div>
                <div className="mt-0.5 font-medium tabular-nums">{detail.duration ? `${detail.duration} ms` : "—"}</div>
              </div>
            </div>

            {detail.errorMessage && (
              <div className="rounded-lg border border-danger/30 bg-danger/5 p-2.5 text-xs text-danger">
                {detail.errorMessage}
              </div>
            )}

            <div>
              <div className="mb-1.5 text-xs font-medium text-text-secondary">步骤明细</div>
              <div className="space-y-1.5">
                {(detail.stepResults || []).map((s, i) => {
                  const Icon = STEP_ICON[s.status] || MinusCircle;
                  return (
                    <div key={i} className="flex items-start gap-2 rounded-lg border border-border/50 bg-bg-elevated/30 px-2.5 py-2">
                      <Icon className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${STEP_COLOR[s.status] || "text-text-tertiary"}`} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-text-tertiary">步骤 {s.order}</span>
                          <span className="text-[11px] font-medium">{s.action}</span>
                          {s.duration > 0 && <span className="text-[10px] text-text-tertiary">{s.duration} ms</span>}
                        </div>
                        <div className="mt-0.5 text-[11px] text-text-secondary break-words">{s.message}</div>
                      </div>
                    </div>
                  );
                })}
                {!(detail.stepResults || []).length && (
                  <div className="py-4 text-center text-xs text-text-tertiary">无步骤明细</div>
                )}
              </div>
            </div>

            {detail.log && (
              <div>
                <div className="mb-1.5 text-xs font-medium text-text-secondary">执行日志</div>
                <pre className="max-h-64 overflow-auto rounded-lg border border-border/60 bg-bg-elevated/50 p-2.5 text-[11px] leading-relaxed text-text-secondary whitespace-pre-wrap">
                  {detail.log}
                </pre>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
