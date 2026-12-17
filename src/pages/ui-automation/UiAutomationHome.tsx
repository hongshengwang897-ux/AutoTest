import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { autotestService } from "@/api/services";
import ModuleTree from "@/components/ModuleTree";
import type { UiModule } from "@/types/autotest";
import { promptAction } from "@/components/PromptDialog"; // FIX-C15: 删除确认移入 ModuleTree，confirmAction 不再使用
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
import ElementsManage from "./ElementsManage"; // FIX-C2: 元素管理页签（组件此前已存在但未被引用）

type TabKey = "pages" | "elements" | "pageSteps" | "testcases" | "executions" | "batch" | "publicData" | "envConfigs" | "actuators" | "explore";

const TABS: { key: TabKey; label: string }[] = [
  { key: "pages", label: "页面管理" },
  { key: "elements", label: "元素管理" }, // FIX-C2: 放在「页面管理」之后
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
  // TopBar 全局搜索（/ui-automation?search=xxx）跳转进来时：切到「测试用例」页签并把关键词传给列表过滤
  const [searchParams] = useSearchParams();
  const searchQuery = (searchParams.get("search") || "").trim();

  useEffect(() => {
    if (searchQuery) setActiveTab("testcases");
  }, [searchQuery]);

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
    // FIX-C15: 删除确认已统一移到 ModuleTree（树内删除入口先确认），此处只负责调用与失败提示；
    // 之前不检查 res.ok 导致删除失败（如有用例引用）被静默吞掉
    const res = await autotestService.uiModules.remove(id, projectId);
    if (!res.ok) { toast.error(res.error || "删除模块失败"); return; }
    if (selectedModuleId === id) setSelectedModuleId("");
    void loadModules();
  };

  // FIX-C15: 接线 onRename——ModuleTree 的「编辑模块」此前只弹输入框，service 调用从未接上
  const renameModule = async (id: string, name: string) => {
    const res = await autotestService.uiModules.update(id, { projectId, name }, projectId);
    if (!res.ok) { toast.error(res.error || "重命名模块失败"); return; }
    void loadModules();
  };

  const renderTab = () => {
    switch (activeTab) {
      case "pages": return <PagesManage projectId={projectId} defaultModuleId={selectedModuleId} />;
      // FIX-C2: 元素管理页签渲染（ElementsManage 接收 projectId）
      case "elements": return <ElementsManage projectId={projectId} />;
      case "pageSteps": return <PageStepsManage projectId={projectId} />;
      // FIX-C4: 用例运行提交成功后由父组件切到执行记录页签
      case "testcases": return <TestCasesManage projectId={projectId} searchQuery={searchQuery} onGoExecutions={() => setActiveTab("executions")} />;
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
          // FIX-C15: 接线重命名（ModuleTree 已支持 onRename，之前没接 service 调用）
          onRename={(id, name) => void renameModule(id, name)}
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
