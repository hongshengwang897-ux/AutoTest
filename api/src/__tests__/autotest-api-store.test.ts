import { describe, it, expect, beforeEach, afterEach } from "vitest";
import express from "express";
import { createServer, type Server } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { createAutotestTables } from "../data/autotest-tables.js";
import { createEntityStore } from "../routes/autotest-api-store.js";
import { crudRouter } from "../routes/autotest-entities.js";

describe("autotest entity store", () => {
  let db: DatabaseSync;
  beforeEach(() => { db = new DatabaseSync(":memory:"); createAutotestTables(db); });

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

  it("rejects empty project IDs for detail reads and write operations", () => {
    const store = createEntityStore(db, "api_modules");
    const row = store.create({ projectId: "p1", name: "A" });

    expect(store.get("", row.id)).toBeNull();
    expect(store.update("", row.id, { name: "should-not-update" })).toBeNull();
    expect(store.remove("", row.id)).toBe(false);
    expect(store.get("p1", row.id)?.name).toBe("A");
  });

  it("rejects missing projectId at the CRUD router boundary", async () => {
    const app = express();
    app.use(express.json());
    app.use("/entities", crudRouter("api_modules"));
    const server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("test server did not bind");
    const base = `http://127.0.0.1:${address.port}/entities/missing`;
    try {
      const getResponse = await fetch(base);
      const putResponse = await fetch(base, { method: "PUT", headers: { "content-type": "application/json" }, body: "{}" });
      const deleteResponse = await fetch(base, { method: "DELETE" });
      expect(getResponse.status).toBe(400);
      expect(putResponse.status).toBe(400);
      expect(deleteResponse.status).toBe(400);
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });

  // 回归保护：list 的 extra（如 moduleId）必须真正过滤，否则导入到某模块的接口在列表「看不出来」
  it("filters by extra column (moduleId) so imported interfaces show under their module", () => {
    const store = createEntityStore(db, "api_interfaces");
    const m1 = "mod-1";
    const m2 = "mod-2";
    store.create({ projectId: "p1", name: "导入接口A", method: "GET", url: "/a", moduleId: m1 });
    store.create({ projectId: "p1", name: "导入接口B", method: "POST", url: "/b", moduleId: m1 });
    store.create({ projectId: "p1", name: "手动接口C", method: "GET", url: "/c", moduleId: m2 });

    // 按模块过滤：只返回该模块的接口
    const inM1 = store.list("p1", { moduleId: m1 }).items;
    expect(inM1).toHaveLength(2);
    expect(inM1.map((x) => x.name)).toEqual(["导入接口A", "导入接口B"]);

    const inM2 = store.list("p1", { moduleId: m2 }).items;
    expect(inM2).toHaveLength(1);
    expect(inM2[0].name).toBe("手动接口C");

    // 不传 extra → 返回项目全部接口
    expect(store.list("p1").items).toHaveLength(3);

    // extra 里的非列名参数被忽略（不会误过滤掉全部）
    expect(store.list("p1", { page: "1", pageSize: "10" } as any).items).toHaveLength(3);
  });
});
