import { create } from "zustand";
import { projectsService } from "@/api/services";
import type { Project } from "@/types/autotest";

export const CURRENT_PROJECT_KEY = "autotest.current-project-id";

interface ProjectState {
  currentProjectId: string;
  projects: Project[];
  loading: boolean;
  loaded: boolean;
  error: string | null;
  setCurrentProjectId: (id: string) => void;
  rehydrate: () => void;
  loadProjects: () => Promise<void>;
  validateAgainstProjects: () => void;
}

function readPersisted(): string {
  try { return localStorage.getItem(CURRENT_PROJECT_KEY) || ""; } catch { return ""; }
}

// ProjectSelector 和 ProjectContextGate 可能在同一渲染周期触发加载，复用同一个请求。
let projectsLoadPromise: Promise<void> | null = null;

export const useProjectStore = create<ProjectState>((set, get) => ({
  currentProjectId: readPersisted(),
  projects: [],
  loading: false,
  loaded: false,
  error: null,

  setCurrentProjectId: (id) => {
    try { localStorage.setItem(CURRENT_PROJECT_KEY, id); } catch { /* 忽略隐私模式 */ }
    set({ currentProjectId: id });
  },

  rehydrate: () => {
    set({ currentProjectId: readPersisted() });
  },

  loadProjects: async () => {
    if (projectsLoadPromise) return projectsLoadPromise;
    if (get().loaded) return;

    set({ loading: true, error: null });
    projectsLoadPromise = (async () => {
      try {
        const res = await projectsService.list();
        if (!res.ok) {
          set({ loading: false, loaded: false, error: res.error || "加载项目失败" });
          return;
        }

        const items = res.data?.items || [];
        const current = get().currentProjectId;
        const selectedId = current && items.some((project) => project.id === current)
          ? current
          : items[0]?.id || "";

        set({
          projects: items,
          currentProjectId: selectedId,
          loading: false,
          loaded: true,
          error: null,
        });
        try { localStorage.setItem(CURRENT_PROJECT_KEY, selectedId); } catch { /* 忽略隐私模式 */ }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "加载项目失败";
        set({ loading: false, loaded: false, error: message });
      }
    })().finally(() => {
      projectsLoadPromise = null;
    });

    return projectsLoadPromise;
  },

  validateAgainstProjects: () => {
    const { projects, currentProjectId } = get();
    if (!projects.length) return;
    if (!currentProjectId || !projects.some((p) => p.id === currentProjectId)) {
      get().setCurrentProjectId(projects[0].id);
    }
  },
}));
