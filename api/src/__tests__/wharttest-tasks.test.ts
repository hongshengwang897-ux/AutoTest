import { describe, it, expect } from "vitest";
import { toApiTestDefinition, shouldStop } from "../routes/wharttest-tasks.js";

describe("task execution helpers", () => {
  it("converts interface_data snapshot to runner definition", () => {
    const step = {
      name: "login",
      interfaceData: {
        method: "POST", url: "/api/login",
        headers: [{ key: "X", value: "1", enabled: true }],
        params: [], body: {}, extract: [], variables: {},
        validators: [{ eq: ["status_code", 200] }],
        setupHooks: [], teardownHooks: [], fileIds: [],
      },
    };
    const def = toApiTestDefinition(step);
    expect(def.method).toBe("POST");
    expect(def.url).toBe("/api/login");
    expect(def.headers?.[0].key).toBe("X");
    expect(def.assertions?.[0]).toMatchObject({ source: "status", operator: "equals", expected: "200" });
  });

  it("failFast stops after first failure", () => {
    expect(shouldStop(true, "failed")).toBe(true);
    expect(shouldStop(false, "failed")).toBe(false);
    expect(shouldStop(true, "success")).toBe(false);
  });
});
