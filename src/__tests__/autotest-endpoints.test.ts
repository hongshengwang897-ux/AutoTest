import { describe, it, expect, vi, afterEach } from "vitest";
import { API } from "../api/endpoints";
import { autotestService } from "../api/services/autotest";

describe("AutoTest endpoints", () => {
  afterEach(() => vi.restoreAllMocks());

  it("passes projectId to entity get/update/remove requests", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    await autotestService.apiReports.get("report-1", { projectId: "project-1" });
    await autotestService.apiReports.update("report-1", { name: "updated" }, "project-1");
    await autotestService.apiReports.remove("report-1", "project-1");

    expect(fetchMock.mock.calls.map(([input, init]) => ({
      url: String(input),
      method: init?.method,
      body: init?.body,
    }))).toEqual([
      { url: "/api/autotest/api/reports/report-1?projectId=project-1", method: "GET", body: undefined },
      { url: "/api/autotest/api/reports/report-1", method: "PUT", body: JSON.stringify({ name: "updated", projectId: "project-1" }) },
      { url: "/api/autotest/api/reports/report-1?projectId=project-1", method: "DELETE", body: undefined },
    ]);
  });

  it("exposes projects endpoints", () => {
    expect(API.projects).toBe("/api/projects");
    expect(API.project("p1")).toBe("/api/projects/p1");
  });

  it("exposes api automation endpoints per design", () => {
    expect(API.autotest.api.modules).toBe("/api/autotest/api/modules");
    expect(API.autotest.api.module("m1")).toBe("/api/autotest/api/modules/m1");
    expect(API.autotest.api.interfaces).toBe("/api/autotest/api/interfaces");
    expect(API.autotest.api.testcases).toBe("/api/autotest/api/testcases");
    expect(API.autotest.api.taskSuites).toBe("/api/autotest/api/task-suites");
    expect(API.autotest.api.reports).toBe("/api/autotest/api/reports");
  });

  it("sends the selected interface when syncing a step", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    await autotestService.syncApiStep({ projectId: "project-1", stepId: "step-1", interfaceId: "interface-2", fields: ["method"] });
    expect(fetchMock).toHaveBeenCalledWith("/api/autotest/api/sync", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ projectId: "project-1", stepId: "step-1", interfaceId: "interface-2", fields: ["method"] }),
    }));
  });

  it("exposes ui automation endpoints per design", () => {
    expect(API.autotest.ui.modules).toBe("/api/autotest/ui/modules");
    expect(API.autotest.ui.elements).toBe("/api/autotest/ui/elements");
    expect(API.autotest.ui.pageSteps).toBe("/api/autotest/ui/page-steps");
    expect(API.autotest.ui.testcases).toBe("/api/autotest/ui/testcases");
    expect(API.autotest.ui.actuators).toBe("/api/autotest/ui/actuators");
    expect(API.autotest.ui.trace("e1")).toBe("/api/autotest/ui/executions/e1/trace");
  });

  it("exposes ai endpoints", () => {
    expect(API.ai.configs).toBe("/api/ai/configs");
    expect(API.ai.chat).toBe("/api/ai/chat");
    expect(API.ai.generateApiCase).toBe("/api/ai/generate/api-case");
  });
});
