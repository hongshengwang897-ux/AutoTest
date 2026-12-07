// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { useProjectStore, CURRENT_PROJECT_KEY } from "../store/projectStore";

describe("projectStore", () => {
  beforeEach(() => {
    localStorage.clear();
    useProjectStore.setState({ currentProjectId: "", projects: [], loading: false, loaded: false, error: null });
  });

  it("defaults to empty and persists selection", () => {
    expect(useProjectStore.getState().currentProjectId).toBe("");
    useProjectStore.getState().setCurrentProjectId("p1");
    expect(localStorage.getItem(CURRENT_PROJECT_KEY)).toBe("p1");
    expect(useProjectStore.getState().currentProjectId).toBe("p1");
  });

  it("reads persisted selection on rehydrate", () => {
    localStorage.setItem(CURRENT_PROJECT_KEY, "p2");
    useProjectStore.getState().rehydrate();
    expect(useProjectStore.getState().currentProjectId).toBe("p2");
  });

  it("clears selection when project no longer exists after load", () => {
    localStorage.setItem(CURRENT_PROJECT_KEY, "gone");
    // simulate a loaded project list that does not include "gone"
    useProjectStore.setState({ projects: [{ id: "p1", name: "默认项目", description: "" }] } as any);
    useProjectStore.getState().validateAgainstProjects();
    expect(useProjectStore.getState().currentProjectId).toBe("p1");
  });
});
