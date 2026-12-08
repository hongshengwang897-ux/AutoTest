import { useEffect, useRef, useState } from "react";
import { autotestService } from "@/api/services";
import ModuleTree from "@/components/ModuleTree";
import type { UiModule } from "@/types/autotest";
import { confirmAction } from "@/components/ConfirmDialog";
import { promptAction } from "@/components/PromptDialog";
import { toast } from "@/components/ui/Toast";
import FullscreenButton from "@/components/ui/FullscreenButton";
import PagesManage from "./PagesManage";
import PageStepsManage from "./PageStepsManage";
import TestCasesManage from "./TestCasesManage";
import ExecutionsManage from "./ExecutionsManage";
import PublicDataManage from "./PublicDataManage";
import EnvConfigsManage from "./EnvConfigsManage";
import ActuatorsManage from "./ActuatorsManage";
import UiExplorePage from "./UiExplorePage";

type TabKey = "pages" | "pageSteps" | "testcases" | "executions" | "batch" | "publicData" | "envConfigs" | "actuators" | "explore";

const TABS: { key: TabKey; label: string }[] = [
  { key: "pages", label: "页面管理" },
  { key: "pageSteps", label: "页面步骤" },
  { key: "testcases", label: "测试用例" },
  { key: "executions", label: "执行记录" },
  { key: "batch", label: "批量执行" },
  { key: "publicData", label: "公共数据" },
  { key: "envConfigs", label: "环境配置" },
  { key: "actuators", label: "执行器" },
  { key: "explore", label: "AI 探索" },
];

/** UI 自动化首页 — 左侧模块树 + 右侧功能页签 */
export default function UiAutomationHome({ projectId }: { projectId: string }) {
  const [modules, setModules] = useState<UiModule[]>([]);
  const [selectedModuleId, setSelectedModuleId] = useState("");
  const [activeTab, setActiveTab] = useState<TabKey>("pages");
  const layoutRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLElement>(null);

  const loadModules = async () => {
    const res = await autotestService.uiModules.list({ projectId });
    if (res.ok) setModules(res.data?.items || []);
    else toast.error(res.error || "加载模块失败");
  };

  useEffect(() => { void loadModules(); }, [projectId]);

  const createModule = async (parentId: string, level: number) => {
    const name = await promptAction({ title: "新建模块", label: "模块名称", placeholder: "输入模块名称" });
    if (!name?.trim()) return;
    const res = await autotestService.uiModules.create({ projectId, name: name.trim(), parentId, level, sortOrder: modules.length + 1 });
    if (!res.ok) { toast.error(res.error || "创建模块失败"); return; }
    void loadModules();
  };
  const deleteModule = async (id: string) => {
    if (!await confirmAction({ title: "删除模块？", message: "将删除该模块（含子模块需逐个处理）。", confirmLabel: "确认删除" })) return;
    await autotestService.uiModules.remove(id, projectId);
    if (selectedModuleId === id) setSelectedModuleId("");
    void loadModules();
  };

  const renderTab = () => {
    switch (activeTab) {
      case "pages": return <PagesManage projectId={projectId} defaultModuleId={selectedModuleId} />;
      case "pageSteps": return <PageStepsManage projectId={projectId} />;
      case "testcases": return <TestCasesManage projectId={projectId} />;
      case "executions":
      case "batch": return <ExecutionsManage projectId={projectId} />;
      case "publicData": return <PublicDataManage projectId={projectId} />;
      case "envConfigs": return <EnvConfigsManage projectId={projectId} />;
      case "actuators": return <ActuatorsManage projectId={projectId} />;
      case "explore": return <UiExplorePage projectId={projectId} defaultModuleId={selectedModuleId} />;
      default: return null;
    }
  };

  return (
    <div ref={layoutRef} className="h-full flex gap-2.5">
      {/* 左侧模块面板（AutoTest ModulePanel：280px 卡片 + 阴影） */}
      <aside className="w-[280px] shrink-0 rounded-lg bg-bg-card shadow-[0_0_10px_rgba(0,0,0,0.15)] overflow-hidden">
        <ModuleTree
          nodes={modules}
          selectedId={selectedModuleId}
          onSelect={(id) => setSelectedModuleId(id)}
          onCreate={(p, l) => void createModule(p, l)}
          onDelete={(id) => void deleteModule(id)}
          title="模块管理"
        />
      </aside>
      {/* 右侧内容卡片（圆角 8px + 阴影 + padding 20px + 全屏按钮） */}
      <section ref={contentRef} className="relative flex-1 min-w-0 flex flex-col rounded-lg bg-bg-card shadow-[0_0_10px_rgba(0,0,0,0.15)] p-5">
        <FullscreenButton targetRef={contentRef} />
        {/* card-gutter 页签（AutoTest a-tabs type=card-gutter 风格） */}
        <div className="flex items-center gap-1 mb-3 shrink-0 border-b border-border/60 pr-10">
          {TABS.map((t, i) => (
            <button
              key={t.key}
              onClick={() => setActiveTab(t.key)}
              className={`whitespace-nowrap rounded-t-md border border-b-0 px-3.5 py-1.5 text-xs transition-colors ${
                i > 0 ? "-ml-px" : ""
              } ${activeTab === t.key
                ? "border-border/60 bg-bg-card text-accent font-medium"
                : "border-transparent bg-bg-elevated/60 text-text-tertiary hover:text-accent"}`}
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
