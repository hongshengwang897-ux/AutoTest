import { describe, it, expect } from "vitest";
import { API } from "../api/endpoints";

describe("AutoTest endpoints", () => {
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
