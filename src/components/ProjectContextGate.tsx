import { useEffect, type ReactNode } from "react";
import { FolderKanban, Loader2, RefreshCw } from "lucide-react";
import ProjectSelector from "./ProjectSelector";
import { useProjectStore } from "@/store/projectStore";

interface ProjectContextGateProps {
  children: ReactNode;
  /** Fullscreen project pages do not render TopBar, so expose the selector locally. */
  showSelector?: boolean;
}

/**
 * Loads the project context before mounting any project-scoped page.
 * This prevents direct links from issuing requests with an empty projectId.
 */
export default function ProjectContextGate({ children, showSelector = false }: ProjectContextGateProps) {
  const { currentProjectId, projects, loading, loaded, error, loadProjects } = useProjectStore();

  useEffect(() => {
    if (!loaded && !loading && !error) void loadProjects();
  }, [loaded, loading, error, loadProjects]);

  if (loading || (!loaded && !error)) {
    return (
      <div className="flex min-h-64 items-center justify-center gap-2 text-sm text-text-tertiary">
        <Loader2 className="h-5 w-5 animate-spin text-accent" />
        <span>正在加载项目</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-64 flex-col items-center justify-center gap-3 text-center">
        <div className="flex items-center gap-2 text-sm text-danger">
          <FolderKanban className="h-5 w-5" />
          <span>{error}</span>
        </div>
        <button
          type="button"
          onClick={() => void loadProjects()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border/60 bg-bg-elevated px-3 py-2 text-xs text-text-secondary transition-colors hover:border-accent hover:text-accent"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          重试
        </button>
      </div>
    );
  }

  if (!currentProjectId || projects.length === 0) {
    return (
      <div className="flex min-h-64 flex-col items-center justify-center gap-2 text-center text-sm text-text-tertiary">
        <FolderKanban className="h-6 w-6 opacity-60" />
        <span>暂无项目，请先创建项目</span>
      </div>
    );
  }

  if (!showSelector) return <>{children}</>;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center border-b border-border/60 bg-bg-card/80 px-3 py-2">
        <ProjectSelector />
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}
