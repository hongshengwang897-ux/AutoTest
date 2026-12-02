import { DatabaseSync } from "node:sqlite";
import { describe, it, expect } from "vitest";
import { createWharttestTables, WHARTTEST_TABLES } from "../data/wharttest-tables.js";

describe("createWharttestTables", () => {
  it("creates all declared tables with backfill columns", () => {
    const db = new DatabaseSync(":memory:");
    createWharttestTables(db);
    for (const table of WHARTTEST_TABLES) {
      const row = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table) as { name: string } | undefined;
      expect(row?.name, `table ${table}`).toBe(table);
      const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
      expect(cols.map((c) => c.name), `${table}.source_id`).toContain("source_id");
      expect(cols.map((c) => c.name), `${table}.source_table`).toContain("source_table");
    }
    db.close();
  });

  it("is idempotent", () => {
    const db = new DatabaseSync(":memory:");
    expect(() => { createWharttestTables(db); createWharttestTables(db); }).not.toThrow();
    db.close();
  });

  it("patches existing environments and schedules tables", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(`CREATE TABLE environments (id TEXT PRIMARY KEY, name TEXT NOT NULL)`);
    db.exec(`CREATE TABLE schedules (id TEXT PRIMARY KEY, cron_expression TEXT DEFAULT '')`);
    createWharttestTables(db);
    const envCols = db.prepare("PRAGMA table_info(environments)").all() as { name: string }[];
    expect(envCols.map((c) => c.name)).toContain("parent_id");
    expect(envCols.map((c) => c.name)).toContain("is_default");
    const schedCols = db.prepare("PRAGMA table_info(schedules)").all() as { name: string }[];
    expect(schedCols.map((c) => c.name)).toContain("auto_heal_enabled");
    expect(schedCols.map((c) => c.name)).toContain("heal_case_limit");
    db.close();
  });
});
