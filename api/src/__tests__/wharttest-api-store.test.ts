import { describe, it, expect, beforeEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { createWharttestTables } from "../data/wharttest-tables.js";
import { createEntityStore } from "../routes/wharttest-api-store.js";

describe("wharttest entity store", () => {
  let db: DatabaseSync;
  beforeEach(() => { db = new DatabaseSync(":memory:"); createWharttestTables(db); });

  it("lists only rows of the requested project", () => {
    const store = createEntityStore(db, "api_modules");
    store.create({ projectId: "p1", name: "A" });
    store.create({ projectId: "p2", name: "B" });
    expect(store.list("p1").items.map((x) => x.name)).toEqual(["A"]);
  });

  it("round-trips JSON fields as objects", () => {
    const store = createEntityStore(db, "api_interfaces");
    const created = store.create({ projectId: "p1", name: "login", headers: [{ key: "X", value: "1" }] });
    expect(created.headers).toEqual([{ key: "X", value: "1" }]);
    const fetched = store.get("p1", created.id);
    expect(fetched?.headers).toEqual([{ key: "X", value: "1" }]);
  });

  it("updates and removes with project isolation", () => {
    const store = createEntityStore(db, "api_modules");
    const a = store.create({ projectId: "p1", name: "A" });
    store.update("p1", a.id, { name: "A2" });
    expect(store.get("p1", a.id)?.name).toBe("A2");
    expect(store.get("p2", a.id)).toBeNull();
    expect(store.remove("p1", a.id)).toBe(true);
  });
});
