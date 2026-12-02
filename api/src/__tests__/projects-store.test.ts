import { describe, it, expect, beforeEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { createWharttestTables } from "../data/wharttest-tables.js";
import { createProjectStore } from "../routes/projects-store.js";

describe("projects store", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = new DatabaseSync(":memory:");
    createWharttestTables(db);
  });

  it("seeds a default project on first load", () => {
    const store = createProjectStore(db);
    const items = store.list();
    expect(items.length).toBeGreaterThanOrEqual(1);
    expect(items.some((p) => p.name === "默认项目")).toBe(true);
  });

  it("creates a project and finds it in list", () => {
    const store = createProjectStore(db);
    const created = store.create({ name: "测试项目", description: "desc" });
    expect(created.name).toBe("测试项目");
    expect(store.list().some((p) => p.id === created.id)).toBe(true);
  });

  it("rejects duplicate names with a clear error", () => {
    const store = createProjectStore(db);
    store.create({ name: "重复项目" });
    expect(() => store.create({ name: "重复项目" })).toThrow("项目名已存在");
  });

  it("updates and removes a project", () => {
    const store = createProjectStore(db);
    const created = store.create({ name: "旧名" });
    const updated = store.update(created.id, { name: "新名" });
    expect(updated?.name).toBe("新名");
    expect(store.remove(created.id)).toBe(true);
    expect(store.list().some((p) => p.id === created.id)).toBe(false);
  });
});
