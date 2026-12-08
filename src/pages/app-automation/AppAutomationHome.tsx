import { useCallback, useEffect, useRef, useState } from "react";
import { autotestService } from "@/api/services";
import ModuleTree from "@/components/ModuleTree";
import type { AppModule } from "@/types/autotest";
import { confirmAction } from "@/components/ConfirmDialog";
import { promptAction } from "@/components/PromptDialog";
import { toast } from "@/components/ui/Toast";
import FullscreenButton from "@/components/ui/FullscreenButton";
import DevicesManage from "./DevicesManage";
import AppsManage from "./AppsManage";
import AppTestCasesManage from "./AppTestCasesManage";
import AppExecutionsManage from "./AppExecutionsManage";
import AppExplorePage from "./AppExplorePage";

type TabKey = "testcases" | "devices" | "apps" | "executions" | "explore";

const TABS: { key: TabKey; label: string }[] = [
  { key: "testcases", label: "测试用例" },
  { key: "devices", label: "设备管理" },
  { key: "apps", label: "应用管理" },
  { key: "executions", label: "执行记录" },
  { key: "explore", label: "AI 探索" },
];

/** APP 自动化首页 — 左侧模块树 + 右侧功能页签 */
export default function AppAutomationHome({ projectId }: { projectId: string }) {
  const [modules, setModules] = useState<AppModule[]>([]);
  const [selectedModuleId, setSelectedModuleId] = useState("");
  const [activeTab, setActiveTab] = useState<TabKey>("testcases");
  const contentRef = useRef<HTMLElement>(null);

  const loadModules = useCallback(async () => {
    const res = await autotestService.appAutomation.modules.list(projectId);
    if (res.ok) setModules(res.data.items || []);
    else toast.error(res.error || "加载模块失败");
  }, [projectId]);

  useEffect(() => { void loadModules(); }, [loadModules]);

  const createModule = async (parentId: string, level: number) => {
    const name = await promptAction({ title: "新建模块", label: "模块名称", placeholder: "输入模块名称" });
    if (!name?.trim()) return;
    const res = await autotestService.appAutomation.modules.create({
      projectId, name: name.trim(), parentId, level, sortOrder: modules.length + 1,
    });
    if (!res.ok) { toast.error(res.error || "创建模块失败"); return; }
    void loadModules();
  };

  const deleteModule = async (id: string) => {
    if (!await confirmAction({ title: "删除模块？", message: "将删除该模块。", confirmLabel: "确认删除" })) return;
    const res = await autotestService.appAutomation.modules.remove(id, projectId);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    if (selectedModuleId === id) setSelectedModuleId("");
    void loadModules();
  };

  const renderTab = () => {
    switch (activeTab) {
      case "testcases": return <AppTestCasesManage projectId={projectId} moduleId={selectedModuleId} />;
      case "devices": return <DevicesManage projectId={projectId} />;
      case "apps": return <AppsManage projectId={projectId} />;
      case "executions": return <AppExecutionsManage projectId={projectId} />;
      case "explore": return <AppExplorePage projectId={projectId} defaultModuleId={selectedModuleId} />;
      default: return null;
    }
  };

  return (
    <div className="h-full flex gap-2.5">
      <aside className="w-[280px] shrink-0 rounded-lg bg-bg-card shadow-[0_0_10px_rgba(0,0,0,0.15)] overflow-hidden">
        <ModuleTree
          nodes={modules as any}
          selectedId={selectedModuleId}
          onSelect={(id) => setSelectedModuleId(id)}
          onCreate={(p, l) => void createModule(p, l)}
          onDelete={(id) => void deleteModule(id)}
          title="模块管理"
        />
      </aside>

      <section ref={contentRef} className="relative flex-1 min-w-0 flex flex-col rounded-lg bg-bg-card shadow-[0_0_10px_rgba(0,0,0,0.15)] p-5">
        <FullscreenButton targetRef={contentRef} />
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
