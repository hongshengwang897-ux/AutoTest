import { lazy, Suspense } from "react";
import { BrowserRouter as Router, Routes, Route, useLocation } from "react-router-dom";
import { Loader2 } from "lucide-react";
import Sidebar from "@/components/Sidebar";
import TopBar from "@/components/TopBar";
import ErrorBoundary from "@/components/ErrorBoundary";
import ConfirmDialogHost from "@/components/ConfirmDialog";
import PromptDialogHost from "@/components/PromptDialog";
import ComingSoon from "@/pages/ComingSoon";
import ApiTestingHome from "@/pages/api-testing/ApiTestingHome";

// 页面组件全部懒加载，配合 vite manualChunks 做代码分割，避免单 bundle 过大
const Dashboard = lazy(() => import("@/pages/Dashboard"));
const Cases = lazy(() => import("@/pages/Cases"));
const CaseEditor = lazy(() => import("@/pages/CaseEditor"));
const Recorder = lazy(() => import("@/pages/Recorder"));
const ElementLibrary = lazy(() => import("@/pages/ElementLibrary"));
const Execution = lazy(() => import("@/pages/Execution"));
const Reports = lazy(() => import("@/pages/Reports"));
const ReportDetail = lazy(() => import("@/pages/ReportDetail"));
const Environments = lazy(() => import("@/pages/Environments"));
const Schedules = lazy(() => import("@/pages/Schedules"));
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
  "/cases": ["首页", "UI自动化测试"],
  "/recorder": ["首页", "录制功能"],
  "/elements": ["首页", "元素库"],
  "/interface-testing": ["首页", "接口测试"],
  "/performance-testing": ["首页", "性能测试"],
  "/execution": ["首页", "执行中心"],
  "/reports": ["首页", "报告中心"],
  "/environments": ["首页", "环境管理"],
  "/schedules": ["首页", "定时调度"],
  "/alerts": ["首页", "告警通知"],
  "/settings": ["首页", "系统设置"],
  // WHartTest 改造新增路由
  "/api-testing": ["首页", "接口自动化"],
  "/ui-automation": ["首页", "UI自动化"],
  "/ui-automation/trace": ["首页", "UI自动化", "Trace 详情"],
  "/task-center": ["首页", "任务中心"],
  "/ai/chat": ["首页", "AI对话"],
  "/ai/configs": ["首页", "系统设置", "LLM 配置"],
  "/ai/prompts": ["首页", "系统设置", "提示词管理"],
};

/** WHartTest 新增路由：精确/前缀匹配面包屑 */
const newRouteTitles: Record<string, string> = {
  "/api-testing": "接口自动化",
  "/ui-automation": "UI自动化",
  "/task-center": "任务中心",
  "/ai/chat": "AI对话",
  "/ai/configs": "LLM 配置",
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
    (location.pathname.startsWith("/cases/")
      ? ["首页", "UI自动化测试", "编辑用例"]
      : location.pathname.startsWith("/reports/")
      ? ["首页", "报告中心", "报告详情"]
      : location.pathname.startsWith("/recorder")
      ? ["首页", "录制功能"]
      : location.pathname.startsWith("/elements")
      ? ["首页", "元素库"]
      : ["首页"]);

  const isFullscreen =
    location.pathname.startsWith("/cases") ||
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
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0">
        {!isFullscreen && <TopBar breadcrumbs={breadcrumbs} />}
        <main className={`flex-1 overflow-hidden pb-16 lg:pb-0 ${isFullscreen ? "" : "p-3 lg:p-6"}`}>
          <Suspense fallback={<PageFallback />}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/cases" element={<Cases />} />
              <Route path="/cases/new" element={<CaseEditor />} />
              <Route path="/cases/:id" element={<CaseEditor />} />
              <Route path="/recorder" element={<Recorder />} />
              <Route path="/elements" element={<ElementLibrary />} />
              <Route path="/interface-testing" element={<ApiTesting />} />
              <Route path="/performance-testing" element={<PerformanceTesting />} />
              <Route path="/execution" element={<Execution />} />
              <Route path="/reports" element={<Reports />} />
              <Route path="/reports/:id" element={<ReportDetail />} />
              <Route path="/environments" element={<Environments />} />
              <Route path="/schedules" element={<Schedules />} />
              <Route path="/alerts" element={<Alerts />} />
              <Route path="/settings" element={<Settings />} />
              {/* WHartTest 改造新路由 */}
              <Route path="/api-testing" element={<ApiTestingHome />} />
              <Route path="/api-testing/*" element={<ApiTestingHome />} />
              <Route path="/ui-automation" element={<ComingSoon title="UI自动化" />} />
              <Route path="/ui-automation/*" element={<ComingSoon title="UI自动化" />} />
              <Route path="/task-center" element={<ComingSoon title="任务中心" />} />
              <Route path="/ai/chat" element={<ComingSoon title="AI对话" />} />
              <Route path="/ai/configs" element={<ComingSoon title="LLM 配置" />} />
              <Route path="/ai/prompts" element={<ComingSoon title="提示词管理" />} />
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
