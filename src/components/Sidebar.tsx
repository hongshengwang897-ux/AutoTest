import { NavLink } from "react-router-dom";
import {
  LayoutDashboard,
  FileCode,
  PlayCircle,
  FileBarChart,
  Server,
  Bell,
  Settings,
  ChevronLeft,
  ChevronRight,
  Circle,
  Library,
  Braces,
  Gauge,
  Moon,
  Sun,
  Sparkles,
  FileText,
  Bot,
  ListChecks,
  Smartphone,
} from "lucide-react";
import { useEffect, useState } from "react";

type Theme = "light" | "dark";
const THEME_STORAGE_KEY = "autotest-theme";

type NavGroup = { label: string; items: { path: string; icon: any; label: string }[] };

const navGroups: NavGroup[] = [
  { label: "概览", items: [{ path: "/", icon: LayoutDashboard, label: "首页" }] },
  {
    label: "自动化测试",
    items: [
      { path: "/testcases", icon: ListChecks, label: "测试用例" },
      { path: "/api-testing", icon: Braces, label: "接口自动化" },
      { path: "/ui-automation", icon: FileCode, label: "UI自动化" },
      { path: "/app-automation", icon: Smartphone, label: "APP自动化" },
      { path: "/performance-testing", icon: Gauge, label: "性能测试" },
    ],
  },
  {
    label: "测试资源",
    items: [
      { path: "/elements", icon: Library, label: "元素库" },
      { path: "/recorder", icon: Circle, label: "录制功能" },
      { path: "/environments", icon: Server, label: "环境管理" },
    ],
  },
  {
    label: "执行与报告",
    items: [
      { path: "/task-center", icon: PlayCircle, label: "任务中心" },
      { path: "/reports", icon: FileBarChart, label: "报告中心" },
      { path: "/alerts", icon: Bell, label: "告警通知" },
    ],
  },
  {
    label: "AI 能力",
    items: [
      { path: "/ai/chat", icon: Sparkles, label: "AI 会话" },
      { path: "/ai/prompts", icon: FileText, label: "提示词管理" },
      { path: "/ai/configs", icon: Bot, label: "LLM 配置" },
    ],
  },
  {
    label: "需求与知识",
    items: [
      { path: "/requirements", icon: ListChecks, label: "需求评审" },
      { path: "/knowledge", icon: FileText, label: "知识库 RAG" },
    ],
  },
  {
    label: "扩展集成",
    items: [
      { path: "/mcp", icon: Bot, label: "MCP 工具" },
      { path: "/skills", icon: Sparkles, label: "Skill 沙箱" },
    ],
  },
];

const navItems = navGroups.flatMap((g) => g.items);

/** 主题（暗/亮）状态与系统色scheme同步，持久化到 localStorage */
function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => localStorage.getItem(THEME_STORAGE_KEY) === "dark" ? "dark" : "light");

  useEffect(() => {
    const isDark = theme === "dark";
    document.documentElement.classList.toggle("dark", isDark);
    document.documentElement.style.colorScheme = isDark ? "dark" : "light";
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  const toggleTheme = () => setTheme((current) => current === "light" ? "dark" : "light");
  const themeActionLabel = theme === "light" ? "切换为暗色主题" : "切换为明亮主题";
  return { theme, toggleTheme, themeActionLabel };
}

/** 品牌区：Logo + 平台名 */
function BrandMark({ collapsed }: { collapsed: boolean }) {
  return (
    <div className="h-16 flex items-center justify-center border-b border-border/60 px-4">
      <div className="flex items-center gap-3">
        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-accent to-accent-hover flex items-center justify-center text-white font-bold text-sm shrink-0">
          WT
        </div>
        {!collapsed && (
          <div className="animate-fade-in">
            <div className="font-semibold text-sm">AutoTest</div>
            <div className="text-xs text-text-tertiary">智能自动化测试平台</div>
          </div>
        )}
      </div>
    </div>
  );
}

/** 底部操作区：主题切换 + 系统设置 + 收起侧栏 */
function SidebarFooter({ collapsed, theme, toggleTheme, themeActionLabel, onToggleCollapse }: {
  collapsed: boolean; theme: Theme; toggleTheme: () => void; themeActionLabel: string; onToggleCollapse: () => void;
}) {
  return (
    <div className="border-t border-border/60 px-2 py-2 space-y-1">
      <button
        type="button"
        onClick={toggleTheme}
        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-text-secondary hover:bg-bg-elevated hover:text-text text-sm transition-colors ${collapsed ? "justify-center" : ""}`}
        title={themeActionLabel}
        aria-label={themeActionLabel}
      >
        {theme === "light" ? <Moon className="w-5 h-5 shrink-0" strokeWidth={1.5} /> : <Sun className="w-5 h-5 shrink-0" strokeWidth={1.5} />}
        {!collapsed && <span>{theme === "light" ? "暗色主题" : "明亮主题"}</span>}
      </button>

      <NavLink
        to="/settings"
        className={({ isActive }) =>
          `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-all duration-200 ${
            isActive
              ? "bg-accent/15 text-accent"
              : "text-text-secondary hover:bg-bg-elevated hover:text-text"
          } ${collapsed ? "justify-center" : ""}`
        }
      >
        <Settings className="w-5 h-5 shrink-0" strokeWidth={1.5} />
        {!collapsed && <span>系统设置</span>}
      </NavLink>

      <button
        onClick={onToggleCollapse}
        className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-text-tertiary hover:bg-bg-elevated hover:text-text text-sm transition-colors"
      >
        {collapsed ? (
          <ChevronRight className="w-5 h-5 shrink-0" strokeWidth={1.5} />
        ) : (
          <ChevronLeft className="w-5 h-5 shrink-0" strokeWidth={1.5} />
        )}
        {!collapsed && <span>收起侧栏</span>}
      </button>
    </div>
  );
}

/** 移动端底部导航栏 */
function MobileNavBar({ theme, toggleTheme, themeActionLabel }: { theme: Theme; toggleTheme: () => void; themeActionLabel: string }) {
  return (
    <nav className="fixed bottom-0 inset-x-0 z-40 lg:hidden h-16 bg-bg-card border-t border-border/60 flex items-center overflow-x-auto px-1">
      {[...navItems, { path: "/settings", icon: Settings, label: "设置" }].map((item) => (
        <NavLink key={item.path} to={item.path} end={item.path === "/"} className={({ isActive }) => `min-w-16 h-full px-2 flex flex-col items-center justify-center gap-1 text-[10px] ${isActive ? "text-accent" : "text-text-tertiary"}`}>
          <item.icon className="w-4 h-4" strokeWidth={1.5} />
          <span className="whitespace-nowrap">{item.label}</span>
        </NavLink>
      ))}
      <button type="button" onClick={toggleTheme} className="min-w-16 h-full px-2 flex flex-col items-center justify-center gap-1 text-[10px] text-text-tertiary" title={themeActionLabel} aria-label={themeActionLabel}>
        {theme === "light" ? <Moon className="w-4 h-4" strokeWidth={1.5} /> : <Sun className="w-4 h-4" strokeWidth={1.5} />}
        <span className="whitespace-nowrap">{theme === "light" ? "暗色" : "明亮"}</span>
      </button>
    </nav>
  );
}

export default function Sidebar() {
  const [collapsed, setCollapsed] = useState(false);
  const { theme, toggleTheme, themeActionLabel } = useTheme();

  return (
    <>
    <aside
      className={`${
        collapsed ? "w-16" : "w-56"
      } transition-all duration-300 bg-bg-card border-r border-border/60 hidden lg:flex flex-col h-screen sticky top-0`}
    >
      <BrandMark collapsed={collapsed} />

      <nav className="flex-1 py-4 px-2 space-y-4 overflow-y-auto">
        {navGroups.map((group) => (
          <div key={group.label}>
            {!collapsed && <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-text-tertiary/70">{group.label}</div>}
            <div className="space-y-1">
              {group.items.map((item) => (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={item.path === "/"}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-all duration-200 group ${
                      isActive
                        ? "bg-accent/15 text-accent font-medium"
                        : "text-text-secondary hover:bg-bg-elevated hover:text-text"
                    } ${collapsed ? "justify-center" : ""}`
                  }
                  title={collapsed ? item.label : undefined}
                >
                  <item.icon className="w-5 h-5 shrink-0" strokeWidth={1.5} />
                  {!collapsed && <span className="animate-fade-in">{item.label}</span>}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      <SidebarFooter
        collapsed={collapsed}
        theme={theme}
        toggleTheme={toggleTheme}
        themeActionLabel={themeActionLabel}
        onToggleCollapse={() => setCollapsed(!collapsed)}
      />

      {!collapsed && (
        <div className="px-4 py-3 border-t border-border/60">
          <div className="text-xs text-text-tertiary">v0.1.0 · Prototype</div>
        </div>
      )}
    </aside>
    <MobileNavBar theme={theme} toggleTheme={toggleTheme} themeActionLabel={themeActionLabel} />
    </>
  );
}
