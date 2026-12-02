import { Construction } from "lucide-react";

/** 新路由占位页：SP2/SP3/SP4 将逐一替换为真实页面 */
export default function ComingSoon({ title }: { title: string }) {
  return (
    <div className="h-full flex flex-col items-center justify-center gap-3 text-center p-6 animate-fade-in">
      <div className="w-14 h-14 rounded-2xl bg-accent/10 flex items-center justify-center">
        <Construction className="w-7 h-7 text-accent" strokeWidth={1.5} />
      </div>
      <h2 className="text-base font-semibold text-text">{title}</h2>
      <p className="text-xs text-text-tertiary max-w-md">
        该模块属于 WHartTest 改造范围，将在后续子项目（SP2 接口自动化 / SP3 UI 自动化 / SP4 AI）中逐步实现。
      </p>
    </div>
  );
}
