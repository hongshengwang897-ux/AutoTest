import { lazy, Suspense } from "react";
import { BrowserRouter as Router, Routes, Route, useLocation } from "react-router-dom";
import { Loader2 } from "lucide-react";
import Sidebar from "@/components/Sidebar";
import TopBar from "@/components/TopBar";
import ErrorBoundary from "@/components/ErrorBoundary";
import ConfirmDialogHost from "@/components/ConfirmDialog";
import PromptDialogHost from "@/components/PromptDialog";
import ToastHost from "@/components/ui/Toast";
import ComingSoon from "@/pages/ComingSoon";
import ApiTestingHome from "@/pages/api-testing/ApiTestingHome";
import UiAutomationHome from "@/pages/ui-automation/UiAutomationHome";
import TraceDetail from "@/pages/ui-automation/TraceDetail";
import AppAutomationHome from "@/pages/app-automation/AppAutomationHome";
import AiChatPage from "@/pages/ai/AiChatPage";
import AiConfigsPage from "@/pages/ai/AiConfigsPage";
import TaskCenter from "@/pages/task-center/TaskCenter";
import TestCaseCenter from "@/pages/testcase-center/TestCaseCenter";
import RequirementReviewPage from "@/pages/p3/RequirementReviewPage";
import KnowledgePage from "@/pages/p3/KnowledgePage";
import McpPage from "@/pages/p3/McpPage";
import SkillsPage from "@/pages/p3/SkillsPage";
import { useProjectStore } from "@/store/projectStore";
import ProjectContextGate from "@/components/ProjectContextGate";
import type { ReactNode } from "react";

/** 把当前 projectId 注入 AutoTest 新页面，并在业务请求前完成项目上下文加载。 */
function ProjectAware({ children, showSelector = false }: { children: (projectId: string) => ReactNode; showSelector?: boolean }) {
  const projectId = useProjectStore((s) => s.currentProjectId);
  return (
    <ProjectContextGate showSelector={showSelector}>
      {projectId ? children(projectId) : null}
    </ProjectContextGate>
  );
}

// 页面组件全部懒加载，配合 vite manualChunks 做代码分割，避免单 bundle 过大
const Dashboard = lazy(() => import("@/pages/Dashboard"));
const Recorder = lazy(() => import("@/pages/Recorder"));
const ElementLibrary = lazy(() => import("@/pages/ElementLibrary"));
const Reports = lazy(() => import("@/pages/Reports"));
const ReportDetail = lazy(() => import("@/pages/ReportDetail"));
const Environments = lazy(() => import("@/pages/Environments"));
const Alerts = lazy(() => import("@/pages/Alerts"));
const Settings = lazy(() => import("@/pages/Settings"));
const ApiTesting = lazy(() => import("@/pages/ApiTesting"));
const PerformanceTesting = lazy(() => import("@/pages/PerformanceTesting"));

// 路由切换时的居中加载态，与各页面加载态视觉一致
function PageFallback() {
  return (
    <div className="flex items-center justify-center h-64">
      <Loader2 className="w-6 h-6 text-accent animate-spin" />
    </div>
  );
}

const pageTitles: Record<string, string[]> = {
  "/": ["首页", "Dashboard"],
  "/recorder": ["首页", "录制功能"],
  "/elements": ["首页", "元素库"],
  "/interface-testing": ["首页", "接口测试"],
  "/performance-testing": ["首页", "性能测试"],
  "/reports": ["首页", "报告中心"],
  "/environments": ["首页", "环境管理"],
  "/alerts": ["首页", "告警通知"],
  "/settings": ["首页", "系统设置"],
  // AutoTest 改造新增路由
  "/api-testing": ["首页", "接口自动化"],
  "/ui-automation": ["首页", "UI自动化"],
  "/ui-automation/trace": ["首页", "UI自动化", "Trace 详情"],
  "/app-automation": ["首页", "APP自动化"],
  "/task-center": ["首页", "任务中心"],
  "/testcases": ["首页", "测试用例"],
  "/ai/chat": ["首页", "AI 会话"],
  "/ai/configs": ["首页", "AI 能力", "LLM 配置"],
  "/ai/prompts": ["首页", "AI 能力", "提示词管理"],
  "/requirements": ["首页", "需求评审"],
  "/knowledge": ["首页", "知识库 RAG"],
  "/mcp": ["首页", "MCP 工具"],
  "/skills": ["首页", "Skill 沙箱"],
};

/** AutoTest 新增路由：精确/前缀匹配面包屑 */
const newRouteTitles: Record<string, string> = {
  "/api-testing": "接口自动化",
  "/ui-automation": "UI自动化",
  "/app-automation": "APP自动化",
  "/task-center": "任务中心",
  "/testcases": "测试用例",
  "/ai/chat": "AI 会话",
  "/ai/configs": "LLM 配置",
  "/requirements": "需求评审",
  "/knowledge": "知识库 RAG",
  "/mcp": "MCP 工具",
  "/skills": "Skill 沙箱",
  "/ai/prompts": "提示词管理",
};

function newRouteBreadcrumbs(pathname: string): string[] | null {
  for (const [prefix, title] of Object.entries(newRouteTitles)) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      if (prefix === "/ui-automation" && pathname.startsWith("/ui-automation/trace/")) {
        return ["首页", "UI自动化", "Trace 详情"];
      }
      return ["首页", title];
    }
  }
  return null;
}

function Layout() {
  const location = useLocation();
  const breadcrumbs =
    newRouteBreadcrumbs(location.pathname) ||
    pageTitles[location.pathname] ||
    (location.pathname.startsWith("/reports/")
      ? ["首页", "报告中心", "报告详情"]
      : location.pathname.startsWith("/recorder")
      ? ["首页", "录制功能"]
      : location.pathname.startsWith("/elements")
      ? ["首页", "元素库"]
      : ["首页"]);

  const isFullscreen =
    location.pathname.startsWith("/recorder") ||
    location.pathname.startsWith("/elements") ||
    location.pathname.startsWith("/interface-testing") ||
    location.pathname.startsWith("/performance-testing") ||
    location.pathname.startsWith("/api-testing") ||
    location.pathname.startsWith("/ui-automation");

  return (
    <div className="flex min-h-screen">
      <ConfirmDialogHost />
      <PromptDialogHost />
      <ToastHost />
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0">
        {!isFullscreen && <TopBar breadcrumbs={breadcrumbs} />}
        <main className={`flex-1 overflow-hidden pb-16 lg:pb-0 ${isFullscreen ? "" : "p-3 lg:p-6"}`}>
          <Suspense fallback={<PageFallback />}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/recorder" element={<Recorder />} />
              <Route path="/elements" element={<ElementLibrary />} />
              <Route path="/interface-testing" element={<ApiTesting />} />
              <Route path="/performance-testing" element={<PerformanceTesting />} />
              <Route path="/reports" element={<Reports />} />
              <Route path="/reports/:id" element={<ReportDetail />} />
              <Route path="/environments" element={<Environments />} />
              <Route path="/alerts" element={<Alerts />} />
              <Route path="/settings" element={<Settings />} />
              {/* AutoTest 改造新路由 */}
              <Route path="/api-testing" element={<ProjectAware showSelector>{(pid) => <ApiTestingHome projectId={pid} />}</ProjectAware>} />
              <Route path="/api-testing/*" element={<ProjectAware showSelector>{(pid) => <ApiTestingHome projectId={pid} />}</ProjectAware>} />
              <Route path="/ui-automation" element={<ProjectAware showSelector>{(pid) => <UiAutomationHome projectId={pid} />}</ProjectAware>} />
              <Route path="/ui-automation/*" element={<ProjectAware showSelector>{(pid) => <UiAutomationHome projectId={pid} />}</ProjectAware>} />
              <Route path="/ui-automation/trace/:id" element={<ProjectAware showSelector>{(pid) => <TraceDetail projectId={pid} />}</ProjectAware>} />
              <Route path="/app-automation" element={<ProjectAware>{(pid) => <AppAutomationHome projectId={pid} />}</ProjectAware>} />
              <Route path="/app-automation/*" element={<ProjectAware>{(pid) => <AppAutomationHome projectId={pid} />}</ProjectAware>} />
              <Route path="/ai/chat" element={<ProjectAware>{(pid) => <AiChatPage projectId={pid} />}</ProjectAware>} />
              <Route path="/ai/configs" element={<ProjectAware>{(pid) => <AiConfigsPage projectId={pid} initialTab="llm" />}</ProjectAware>} />
              <Route path="/ai/prompts" element={<ProjectAware>{(pid) => <AiConfigsPage projectId={pid} initialTab="prompts" />}</ProjectAware>} />
              <Route path="/task-center" element={<ProjectAware>{(pid) => <TaskCenter projectId={pid} />}</ProjectAware>} />
              <Route path="/testcases" element={<ProjectAware>{(pid) => <TestCaseCenter projectId={pid} />}</ProjectAware>} />
              <Route path="/requirements" element={<ProjectAware>{(pid) => <RequirementReviewPage projectId={pid} />}</ProjectAware>} />
              <Route path="/knowledge" element={<ProjectAware>{(pid) => <KnowledgePage projectId={pid} />}</ProjectAware>} />
              <Route path="/mcp" element={<ProjectAware>{(pid) => <McpPage projectId={pid} />}</ProjectAware>} />
              <Route path="/skills" element={<ProjectAware>{(pid) => <SkillsPage projectId={pid} />}</ProjectAware>} />
            </Routes>
          </Suspense>
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <Router>
      <ErrorBoundary>
        <Layout />
      </ErrorBoundary>
    </Router>
  );
}
