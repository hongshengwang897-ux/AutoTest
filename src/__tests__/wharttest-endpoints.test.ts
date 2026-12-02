import { describe, it, expect } from "vitest";
import { API } from "../api/endpoints";

describe("WHartTest endpoints", () => {
  it("exposes projects endpoints", () => {
    expect(API.projects).toBe("/api/projects");
    expect(API.project("p1")).toBe("/api/projects/p1");
  });

  it("exposes api automation endpoints per design", () => {
    expect(API.wharttest.api.modules).toBe("/api/wharttest/api/modules");
    expect(API.wharttest.api.module("m1")).toBe("/api/wharttest/api/modules/m1");
    expect(API.wharttest.api.interfaces).toBe("/api/wharttest/api/interfaces");
    expect(API.wharttest.api.testcases).toBe("/api/wharttest/api/testcases");
    expect(API.wharttest.api.taskSuites).toBe("/api/wharttest/api/task-suites");
    expect(API.wharttest.api.reports).toBe("/api/wharttest/api/reports");
  });

  it("exposes ui automation endpoints per design", () => {
    expect(API.wharttest.ui.modules).toBe("/api/wharttest/ui/modules");
    expect(API.wharttest.ui.elements).toBe("/api/wharttest/ui/elements");
    expect(API.wharttest.ui.pageSteps).toBe("/api/wharttest/ui/page-steps");
    expect(API.wharttest.ui.testcases).toBe("/api/wharttest/ui/testcases");
    expect(API.wharttest.ui.actuators).toBe("/api/wharttest/ui/actuators");
    expect(API.wharttest.ui.trace("e1")).toBe("/api/wharttest/ui/executions/e1/trace");
  });

  it("exposes ai endpoints", () => {
    expect(API.ai.configs).toBe("/api/ai/configs");
    expect(API.ai.chat).toBe("/api/ai/chat");
    expect(API.ai.generateApiCase).toBe("/api/ai/generate/api-case");
  });
});
