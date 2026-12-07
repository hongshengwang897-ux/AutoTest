import { useEffect } from "react";
import { FolderKanban, RefreshCw } from "lucide-react";
import { useProjectStore } from "@/store/projectStore";

/** 顶部全局项目选择器：切换项目后所有页面按 projectId 重新加载 */
export default function ProjectSelector() {
  const { projects, currentProjectId, loading, loaded, error, loadProjects, setCurrentProjectId } = useProjectStore();

  useEffect(() => {
    if (!loaded && !loading && !error) void loadProjects();
  }, [loaded, loading, error, loadProjects]);

  if (error) {
    return (
      <div className="flex items-center gap-2 text-xs text-danger" title={error}>
        <FolderKanban className="w-4 h-4 shrink-0" strokeWidth={1.5} />
        <span>项目加载失败</span>
        <button type="button" onClick={() => void loadProjects()} className="inline-flex items-center gap-1 rounded border border-danger/30 px-1.5 py-1 hover:bg-danger/10" aria-label="重试加载项目">
          <RefreshCw className="h-3 w-3" /> 重试
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1.5" title="当前项目">
      <FolderKanban className="w-4 h-4 text-text-tertiary shrink-0" strokeWidth={1.5} />
      <select
        value={currentProjectId}
        onChange={(e) => setCurrentProjectId(e.target.value)}
        disabled={loading || projects.length === 0}
        aria-label="当前项目"
        className="max-w-40 bg-bg-elevated border border-border/60 rounded-lg px-2 py-1.5 text-xs text-text focus:outline-none focus:border-accent disabled:opacity-60"
      >
        {projects.length === 0 && <option value="">{loading ? "加载中..." : "暂无项目"}</option>}
        {projects.map((p) => (
          <option key={p.id} value={p.id}>{p.name}</option>
        ))}
      </select>
    </div>
  );
}
