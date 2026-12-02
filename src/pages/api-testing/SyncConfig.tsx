/** WHartTest 接口自动化 — SyncConfig（任务 9/10 实现） */
export default function SyncConfig({ projectId }: { projectId: string }) {
  return (
    <div className="h-full flex items-center justify-center text-xs text-text-tertiary">
      SyncConfig（项目：{projectId || "默认"}）— 待任务 9/10 实现
    </div>
  );
}
