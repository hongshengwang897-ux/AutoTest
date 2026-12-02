/** WHartTest 接口自动化 — TaskManage（任务 9/10 实现） */
export default function TaskManage({ projectId }: { projectId: string }) {
  return (
    <div className="h-full flex items-center justify-center text-xs text-text-tertiary">
      TaskManage（项目：{projectId || "默认"}）— 待任务 9/10 实现
    </div>
  );
}
