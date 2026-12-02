import { useEffect } from "react";
import { FolderKanban } from "lucide-react";
import { useProjectStore } from "@/store/projectStore";

/** 顶部全局项目选择器：切换项目后所有页面按 projectId 重新加载 */
export default function ProjectSelector() {
  const { projects, currentProjectId, loading, loadProjects, setCurrentProjectId } = useProjectStore();

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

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
        {projects.length === 0 && <option value="">{loading ? "加载中..." : "无项目"}</option>}
        {projects.map((p) => (
          <option key={p.id} value={p.id}>{p.name}</option>
        ))}
      </select>
    </div>
  );
}
