import { useRef, useState } from "react";
import { useProjectStore } from "@/store/projectStore";
import FullscreenButton from "@/components/ui/FullscreenButton";
import InterfaceManage from "./InterfaceManage";
import InterfaceCases from "./InterfaceCases";
import ScenarioCases from "./ScenarioCases";
import TaskManage from "./TaskManage";
import ApiReports from "./ApiReports";
import EnvManage from "./EnvManage";
import FunctionsManage from "./FunctionsManage";
import SyncConfig from "./SyncConfig";

/** WHartTest CardTabs 页签（药丸式：灰底圆角 6px，激活主色 10% 背景） */
const TABS = [
  { id: "interfaces", label: "接口管理" },
  { id: "interface-cases", label: "接口用例" },
  { id: "scenario-cases", label: "场景用例" },
  { id: "tasks", label: "测试任务" },
  { id: "reports", label: "测试报告" },
  { id: "env", label: "环境管理" },
  { id: "functions", label: "自定义函数" },
  { id: "sync", label: "同步配置" },
] as const;

type TabId = (typeof TABS)[number]["id"];

/** 接口自动化 8 页签容器（WHartTest ApiTestingView：CardTabs + 全屏按钮） */
export default function ApiTestingHome() {
  const [tab, setTab] = useState<TabId>("interfaces");
  const { currentProjectId } = useProjectStore();
  const rootRef = useRef<HTMLDivElement>(null);

  const renderTab = () => {
    switch (tab) {
      case "interfaces": return <InterfaceManage projectId={currentProjectId} />;
      case "interface-cases": return <InterfaceCases projectId={currentProjectId} />;
      case "scenario-cases": return <ScenarioCases projectId={currentProjectId} />;
      case "tasks": return <TaskManage projectId={currentProjectId} />;
      case "reports": return <ApiReports projectId={currentProjectId} />;
      case "env": return <EnvManage projectId={currentProjectId} />;
      case "functions": return <FunctionsManage projectId={currentProjectId} />;
      case "sync": return <SyncConfig projectId={currentProjectId} />;
      default: return null;
    }
  };

  return (
    <div className="h-[calc(100vh-4rem)] lg:h-screen p-2.5 lg:p-3 bg-bg animate-fade-in">
      <div ref={rootRef} className="relative h-full flex flex-col rounded-lg bg-bg-card shadow-[0_0_10px_rgba(0,0,0,0.15)] overflow-hidden">
        <FullscreenButton targetRef={rootRef} />
        {/* WHartTest card-tabs-nav：页签列表 + 全屏按钮 */}
        <div className="flex items-center gap-2 px-2.5 py-2 border-b border-border/60 shrink-0">
          <div className="flex flex-wrap gap-1.5 flex-1 min-w-0">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`whitespace-nowrap rounded-md px-3 py-1 text-xs leading-5 transition-colors ${
                  tab === t.id
                    ? "bg-accent/10 text-accent font-medium"
                    : "bg-bg-elevated text-text-tertiary hover:text-text hover:bg-border/40"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
        {/* card-tabs-content：绝对定位铺满 */}
        <div className="flex-1 min-h-0 p-4">
          {renderTab()}
        </div>
      </div>
    </div>
  );
}
