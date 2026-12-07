// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import ProjectContextGate from "../components/ProjectContextGate";
import { useProjectStore } from "../store/projectStore";

const child = <div>业务内容</div>;

function setProjectState(overrides: Partial<ReturnType<typeof useProjectStore.getState>> = {}) {
  useProjectStore.setState({
    currentProjectId: "",
    projects: [],
    loading: false,
    loaded: true,
    error: null,
    loadProjects: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  });
}

describe("ProjectContextGate", () => {
  beforeEach(() => {
    setProjectState();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("shows the loading state while the project context is loading", () => {
    setProjectState({ loading: true });

    render(<ProjectContextGate>{child}</ProjectContextGate>);

    expect(screen.getByText("正在加载项目")).toBeTruthy();
    expect(screen.queryByText("业务内容")).toBeNull();
  });

  it("shows an empty-project state when there are no projects", () => {
    render(<ProjectContextGate>{child}</ProjectContextGate>);

    expect(screen.getByText("暂无项目，请先创建项目")).toBeTruthy();
    expect(screen.queryByText("业务内容")).toBeNull();
  });

  it("shows the load error and retries loading projects", () => {
    const loadProjects = vi.fn().mockResolvedValue(undefined);
    setProjectState({ error: "网络错误", loadProjects });

    render(<ProjectContextGate>{child}</ProjectContextGate>);

    expect(screen.getByText("网络错误")).toBeTruthy();
    const callsBeforeRetry = loadProjects.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "重试" }));

    expect(loadProjects).toHaveBeenCalledTimes(callsBeforeRetry + 1);
    expect(screen.queryByText("业务内容")).toBeNull();
  });
});
