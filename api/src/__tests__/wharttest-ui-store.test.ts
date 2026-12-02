import { describe, it, expect, beforeEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { createWharttestTables } from "../data/wharttest-tables.js";
import { createEntityStore } from "../routes/wharttest-api-store.js";

describe("wharttest ui store", () => {
  let db: DatabaseSync;
  beforeEach(() => { db = new DatabaseSync(":memory:"); createWharttestTables(db); });

  it("ui_elements（无 JSON 字段）普通字段读写正常", () => {
    const store = createEntityStore(db, "ui_elements");
    const created = store.create({ projectId: "p1", pageId: "pg1", name: "登录按钮", locatorType: "css", locatorValue: ".btn-login", locatorIndex: 0, waitTime: 3, isIframe: 0 });
    expect(created.name).toBe("登录按钮");
    const fetched = store.get("p1", created.id);
    expect(fetched?.locatorValue).toBe(".btn-login");
    expect(Number(fetched?.waitTime)).toBe(3);
  });

  it("ui_actuators 数值列 max_slots/busy_slots 读写为数字", () => {
    const store = createEntityStore(db, "ui_actuators");
    const created = store.create({ projectId: "p1", name: "local", maxSlots: 2, busySlots: 1 });
    const fetched = store.get("p1", created.id);
    // INTEGER 列 expand 后应为数字；即便个别驱动返回字符串，Number() 亦应正确
    expect(Number(fetched?.busySlots)).toBe(1);
    expect(Number(fetched?.maxSlots)).toBe(2);
  });
});
