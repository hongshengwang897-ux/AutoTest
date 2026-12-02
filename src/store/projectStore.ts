import { create } from "zustand";
import { projectsService } from "@/api/services";
import type { Project } from "@/types/wharttest";

export const CURRENT_PROJECT_KEY = "wharttest.current-project-id";

interface ProjectState {
  currentProjectId: string;
  projects: Project[];
  loading: boolean;
  error: string | null;
  setCurrentProjectId: (id: string) => void;
  rehydrate: () => void;
  loadProjects: () => Promise<void>;
  validateAgainstProjects: () => void;
}

function readPersisted(): string {
  try { return localStorage.getItem(CURRENT_PROJECT_KEY) || ""; } catch { return ""; }
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  currentProjectId: readPersisted(),
  projects: [],
  loading: false,
  error: null,

  setCurrentProjectId: (id) => {
    try { localStorage.setItem(CURRENT_PROJECT_KEY, id); } catch { /* 忽略隐私模式 */ }
    set({ currentProjectId: id });
  },

  rehydrate: () => {
    set({ currentProjectId: readPersisted() });
  },

  loadProjects: async () => {
    set({ loading: true, error: null });
    const res = await projectsService.list();
    if (!res.ok) {
      set({ loading: false, error: res.error || "加载项目失败" });
      return;
    }
    const items = res.data.items || [];
    set({ projects: items, loading: false });
    const current = get().currentProjectId;
    if (!current || !items.some((p) => p.id === current)) {
      const fallback = items[0]?.id || "";
      get().setCurrentProjectId(fallback);
    }
  },

  validateAgainstProjects: () => {
    const { projects, currentProjectId } = get();
    if (!projects.length) return;
    if (!currentProjectId || !projects.some((p) => p.id === currentProjectId)) {
      get().setCurrentProjectId(projects[0].id);
    }
  },
}));
