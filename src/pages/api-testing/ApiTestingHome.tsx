import { useState } from "react";
import {
  Braces, ListChecks, Layers3, PlayCircle, FileBarChart, Server, Code2, RefreshCw,
} from "lucide-react";
import { useProjectStore } from "@/store/projectStore";
import InterfaceManage from "./InterfaceManage";
import InterfaceCases from "./InterfaceCases";
import ScenarioCases from "./ScenarioCases";
import TaskManage from "./TaskManage";
import ApiReports from "./ApiReports";
import EnvManage from "./EnvManage";
import FunctionsManage from "./FunctionsManage";
import SyncConfig from "./SyncConfig";

const TABS = [
  { id: "interfaces", label: "接口管理", icon: Braces },
  { id: "interface-cases", label: "接口用例", icon: ListChecks },
  { id: "scenario-cases", label: "场景用例", icon: Layers3 },
  { id: "tasks", label: "测试任务", icon: PlayCircle },
  { id: "reports", label: "测试报告", icon: FileBarChart },
  { id: "env", label: "环境管理", icon: Server },
  { id: "functions", label: "自定义函数", icon: Code2 },
  { id: "sync", label: "同步配置", icon: RefreshCw },
] as const;

type TabId = (typeof TABS)[number]["id"];

/** 接口自动化 8 页签容器 */
export default function ApiTestingHome() {
  const [tab, setTab] = useState<TabId>("interfaces");
  const { currentProjectId } = useProjectStore();

  return (
    <div className="h-[calc(100vh-4rem)] lg:h-screen flex flex-col bg-bg animate-fade-in">
      <header className="shrink-0 border-b border-border/60 bg-bg-card">
        <div className="flex items-center gap-2 px-4 h-12">
          <Braces className="w-5 h-5 text-accent shrink-0" />
          <h1 className="text-sm font-semibold">接口自动化</h1>
          <span className="text-[10px] text-text-tertiary ml-2">项目：{currentProjectId || "默认"}</span>
        </div>
        <nav className="flex overflow-x-auto px-2">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-1.5 px-3 h-10 shrink-0 text-xs border-b-2 transition-colors ${
                tab === t.id ? "border-accent text-accent font-medium" : "border-transparent text-text-secondary hover:text-text"
              }`}
            >
              <t.icon className="w-3.5 h-3.5" strokeWidth={1.5} />
              {t.label}
            </button>
          ))}
        </nav>
      </header>
      <main className="flex-1 min-h-0 overflow-hidden p-3 lg:p-4">
        {tab === "interfaces" && <InterfaceManage projectId={currentProjectId} />}
        {tab === "interface-cases" && <InterfaceCases projectId={currentProjectId} />}
        {tab === "scenario-cases" && <ScenarioCases projectId={currentProjectId} />}
        {tab === "tasks" && <TaskManage projectId={currentProjectId} />}
        {tab === "reports" && <ApiReports projectId={currentProjectId} />}
        {tab === "env" && <EnvManage projectId={currentProjectId} />}
        {tab === "functions" && <FunctionsManage projectId={currentProjectId} />}
        {tab === "sync" && <SyncConfig projectId={currentProjectId} />}
      </main>
    </div>
  );
}
