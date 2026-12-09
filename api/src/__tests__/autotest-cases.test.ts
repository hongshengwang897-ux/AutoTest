import { describe, it, expect, beforeEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { createAutotestTables } from "../data/autotest-tables.js";
import { createCaseStore } from "../routes/autotest-cases.js";

const snapshot = (url: string) => ({
  method: "POST", url, headers: [], params: [], body: {},
  extract: [], variables: {}, validators: [], setupHooks: [], teardownHooks: [], fileIds: [],
});

describe("api case store", () => {
  let db: DatabaseSync;
  beforeEach(() => { db = new DatabaseSync(":memory:"); createAutotestTables(db); });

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
    // 用例创建会校验目标接口存在，先插入接口行
    db.prepare("INSERT INTO api_interfaces (id, project_id, name, method, url, created_at, updated_at) VALUES (?,?,?,?,?,?,?)")
      .run("i1", "p1", "login", "PUT", "/new", new Date().toISOString(), new Date().toISOString());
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

  it("syncs only declared fields into step snapshot", () => {
    const store = createCaseStore(db);
    // 先创建接口定义（指定 id），再创建引用它的步骤
    db.prepare("INSERT INTO api_interfaces (id, project_id, name, method, url, created_at, updated_at) VALUES (?,?,?,?,?,?,?)")
      .run("i1", "p1", "login", "PUT", "/new", new Date().toISOString(), new Date().toISOString());
    const tc = store.createScenario("p1", { name: "场景" });
    const step = store.addScenarioStep("p1", tc.id, "login", snapshot("/old"), "i1");
    store.syncStep("p1", step.id, ["method"]); // 仅同步 method
    const updated = store.getScenarioStep("p1", step.id)!;
    expect(updated.interfaceData.method).toBe("PUT");
    expect(updated.interfaceData.url).toBe("/old");
  });

  it("accepts the selected interface when syncing and keeps it project-scoped", () => {
    const store = createCaseStore(db);
    const timestamp = new Date().toISOString();
    db.prepare("INSERT INTO api_interfaces (id, project_id, name, method, url, created_at, updated_at) VALUES (?,?,?,?,?, ?, ?)")
      .run("i1", "p1", "old", "GET", "/old", timestamp, timestamp);
    db.prepare("INSERT INTO api_interfaces (id, project_id, name, method, url, created_at, updated_at) VALUES (?,?,?,?,?, ?, ?)")
      .run("i2", "p1", "new", "PATCH", "/new", timestamp, timestamp);
    db.prepare("INSERT INTO api_interfaces (id, project_id, name, method, url, created_at, updated_at) VALUES (?,?,?,?,?, ?, ?)")
      .run("i3", "p2", "other", "DELETE", "/other", timestamp, timestamp);
    const tc = store.createScenario("p1", { name: "场景" });
    const step = store.addScenarioStep("p1", tc.id, "step", snapshot("/snapshot"), "i1");

    const updated = (store.syncStep as any)("p1", step.id, "i2", ["method", "url"]);
    expect(updated.originInterfaceId).toBe("i2");
    expect(updated.interfaceData).toMatchObject({ method: "PATCH", url: "/new" });
    expect(() => (store.syncStep as any)("p1", step.id, "i3", ["method"])).toThrow("关联的接口定义不存在");
  });
});
