import { describe, it, expect, beforeEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { createWharttestTables } from "../data/wharttest-tables.js";
import { createCaseStore } from "../routes/wharttest-cases.js";

const snapshot = (url: string) => ({
  method: "POST", url, headers: [], params: [], body: {},
  extract: [], variables: {}, validators: [], setupHooks: [], teardownHooks: [], fileIds: [],
});

describe("api case store", () => {
  let db: DatabaseSync;
  beforeEach(() => { db = new DatabaseSync(":memory:"); createWharttestTables(db); });

  it("keeps step snapshots independent from interface definition", () => {
    const store = createCaseStore(db);
    const tc = store.createScenario("p1", { name: "场景" });
    const step = store.addScenarioStep("p1", tc.id, "login", snapshot("/old"), "i1");
    // 接口定义随后变更，不应影响已保存的步骤快照
    db.prepare("UPDATE api_interfaces SET url=?, method=? WHERE id=?").run("/new", "PUT", "i1");
    expect(store.getScenarioStep("p1", step.id)?.interfaceData.url).toBe("/old");
  });

  it("enforces a single main step per interface case", () => {
    const store = createCaseStore(db);
    const c = store.createInterfaceCase("p1", { name: "单接口", interfaceId: "i1" });
    store.addInterfaceStep("p1", c.id, "main", "{}");
    expect(() => store.addInterfaceStep("p1", c.id, "main", "{}")).toThrow("只能有一个 main 步骤");
    expect(() => store.addInterfaceStep("p1", c.id, "precondition", "{}")).not.toThrow();
  });

  it("lists and orders scenario steps", () => {
    const store = createCaseStore(db);
    const tc = store.createScenario("p1", { name: "场景" });
    store.addScenarioStep("p1", tc.id, "step1", snapshot("/a"));
    store.addScenarioStep("p1", tc.id, "step2", snapshot("/b"));
    const steps = store.listScenarioSteps("p1", tc.id);
    expect(steps.map((s) => s.name)).toEqual(["step1", "step2"]);
    expect(steps[0].stepOrder).toBe(0);
  });
});
