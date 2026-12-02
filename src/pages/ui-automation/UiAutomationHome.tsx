import { useEffect, useState } from "react";
import { wharttestService } from "@/api/services";
import ModuleTree from "@/components/ModuleTree";
import type { UiModule } from "@/types/wharttest";
import { confirmAction } from "@/components/ConfirmDialog";
import { promptAction } from "@/components/PromptDialog";
import { toast } from "@/components/ui/Toast";
import PagesManage from "./PagesManage";
import PageStepsManage from "./PageStepsManage";
import TestCasesManage from "./TestCasesManage";
import ExecutionsManage from "./ExecutionsManage";
import PublicDataManage from "./PublicDataManage";
import EnvConfigsManage from "./EnvConfigsManage";
import ActuatorsManage from "./ActuatorsManage";

type TabKey = "pages" | "pageSteps" | "testcases" | "executions" | "batch" | "publicData" | "envConfigs" | "actuators";

const TABS: { key: TabKey; label: string }[] = [
  { key: "pages", label: "页面管理" },
  { key: "pageSteps", label: "页面步骤" },
  { key: "testcases", label: "测试用例" },
  { key: "executions", label: "执行记录" },
  { key: "batch", label: "批量执行" },
  { key: "publicData", label: "公共数据" },
  { key: "envConfigs", label: "环境配置" },
  { key: "actuators", label: "执行器" },
];

/** UI 自动化首页 — 左侧模块树 + 右侧功能页签 */
export default function UiAutomationHome({ projectId }: { projectId: string }) {
  const [modules, setModules] = useState<UiModule[]>([]);
  const [selectedModuleId, setSelectedModuleId] = useState("");
  const [activeTab, setActiveTab] = useState<TabKey>("pages");

  const loadModules = async () => {
    const res = await wharttestService.uiModules.list({ projectId });
    if (res.ok) setModules(res.data?.items || []);
    else toast.error(res.error || "加载模块失败");
  };

  useEffect(() => { void loadModules(); }, [projectId]);

  const createModule = async (parentId: string, level: number) => {
    const name = await promptAction({ title: "新建模块", label: "模块名称", placeholder: "输入模块名称" });
    if (!name?.trim()) return;
    const res = await wharttestService.uiModules.create({ projectId, name: name.trim(), parentId, level, sortOrder: modules.length + 1 });
    if (!res.ok) { toast.error(res.error || "创建模块失败"); return; }
    void loadModules();
  };
  const deleteModule = async (id: string) => {
    if (!await confirmAction({ title: "删除模块？", message: "将删除该模块（含子模块需逐个处理）。", confirmLabel: "确认删除" })) return;
    await wharttestService.uiModules.remove(id);
    if (selectedModuleId === id) setSelectedModuleId("");
    void loadModules();
  };

  const renderTab = () => {
    switch (activeTab) {
      case "pages": return <PagesManage projectId={projectId} />;
      case "pageSteps": return <PageStepsManage projectId={projectId} />;
      case "testcases": return <TestCasesManage projectId={projectId} />;
      case "executions":
      case "batch": return <ExecutionsManage projectId={projectId} />;
      case "publicData": return <PublicDataManage projectId={projectId} />;
      case "envConfigs": return <EnvConfigsManage projectId={projectId} />;
      case "actuators": return <ActuatorsManage projectId={projectId} />;
      default: return null;
    }
  };

  return (
    <div className="h-full flex gap-3">
      <aside className="w-56 shrink-0 rounded-lg border border-border/60 bg-bg-card p-2 flex flex-col">
        <ModuleTree
          nodes={modules}
          selectedId={selectedModuleId}
          onSelect={(id) => setSelectedModuleId(id)}
          onCreate={(p, l) => void createModule(p, l)}
          onDelete={(id) => void deleteModule(id)}
          title="UI 模块"
        />
      </aside>
      <section className="flex-1 min-w-0 flex flex-col">
        <div className="flex flex-wrap gap-1 mb-3 shrink-0">
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => setActiveTab(t.key)}
              className={`rounded-lg px-3 py-1.5 text-xs border-b-2 transition-colors ${activeTab === t.key ? "bg-accent/10 text-accent border-accent font-medium" : "border-transparent text-text-secondary hover:text-accent"}`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex-1 min-h-0">{renderTab()}</div>
      </section>
    </div>
  );
}
