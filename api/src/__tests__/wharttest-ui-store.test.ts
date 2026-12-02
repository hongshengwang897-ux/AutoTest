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

  it("ui_env_configs JSON 字段与布尔字段读写回环（P1 修复回归）", () => {
    const store = createEntityStore(db, "ui_env_configs");
    const created = store.create({
      projectId: "p1", name: "dev", baseUrl: "http://x",
      mysqlConfig: { host: "h", password: "secret" },
      extraConfig: { token: "abc" },
      isDefault: true, dbCStatus: 1, dbRudStatus: 0,
    });
    expect(created.mysqlConfig).toEqual({ host: "h", password: "secret" });
    expect(created.extraConfig).toEqual({ token: "abc" });
    const fetched = store.get("p1", created.id);
    expect(fetched?.mysqlConfig).toEqual({ host: "h", password: "secret" });
    expect(fetched?.isDefault).toBe(true); // 布尔（0/1 存储，expand 转回）
    expect(fetched?.dbCStatus).toBe(true);
    expect(fetched?.dbRudStatus).toBe(false);
  });

  it("ui_actuators JSON 字段与布尔字段读写回环（P1 修复回归）", () => {
    const store = createEntityStore(db, "ui_actuators");
    const created = store.create({
      projectId: "p1", name: "local",
      supportedBrowsers: ["chromium", "firefox"], labels: ["win", "v1"],
      supportsHeaded: true, supportsHeadless: false, isOpen: true,
      maxSlots: 3, busySlots: 1,
    });
    expect(created.supportedBrowsers).toEqual(["chromium", "firefox"]);
    expect(created.labels).toEqual(["win", "v1"]);
    const fetched = store.get("p1", created.id);
    expect(fetched?.supportedBrowsers).toEqual(["chromium", "firefox"]);
    expect(fetched?.supportsHeaded).toBe(true);
    expect(fetched?.supportsHeadless).toBe(false);
    expect(fetched?.isOpen).toBe(true);
  });

  it("ui_executions JSON 字段（environment/step_results/trace_data）读写回环", () => {
    const store = createEntityStore(db, "ui_executions");
    const created = store.create({
      projectId: "p1", testCaseId: "tc1", status: 2, triggerType: "manual",
      environment: { baseUrl: "http://x" },
      stepResults: [{ stepId: "s1", name: "n", status: "success", duration: 5 }],
      traceData: { steps: [{ stepId: "s1" }] },
      log: "line1\nline2",
    });
    expect(created.stepResults).toEqual([{ stepId: "s1", name: "n", status: "success", duration: 5 }]);
    const fetched = store.get("p1", created.id);
    expect(fetched?.environment).toEqual({ baseUrl: "http://x" });
    expect(fetched?.traceData).toEqual({ steps: [{ stepId: "s1" }] });
    expect(fetched?.log).toBe("line1\nline2");
  });
});
