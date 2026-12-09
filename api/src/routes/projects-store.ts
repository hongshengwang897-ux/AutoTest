/**
 * Project 作用域的持久化逻辑（与 Express 解耦，便于单测）
 */
import type { DatabaseSync } from "node:sqlite";
import { createId, now } from "../data/db-util.js";

export interface Project {
  id: string;
  name: string;
  description: string;
  sourceId: string;
  sourceTable: string;
  createdAt: string;
  updatedAt: string;
}

function toApi(row: Record<string, any>): Project {
  return {
    id: row.id,
    name: row.name,
    description: row.description || "",
    sourceId: row.source_id || "",
    sourceTable: row.source_table || "",
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || "",
  };
}

export function createProjectStore(db: DatabaseSync) {
  const ensureDefault = () => {
    const row = db.prepare("SELECT id FROM projects WHERE name='默认项目'").get() as { id: string } | undefined;
    if (!row) {
      const ts = now();
      db.prepare(`INSERT INTO projects (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`)
        .run(createId(), "默认项目", "系统默认项目", ts, ts);
    }
  };

  return {
    list(): Project[] {
      ensureDefault();
      const rows = db.prepare("SELECT * FROM projects ORDER BY created_at ASC").all() as Record<string, any>[];
      return rows.map(toApi);
    },
    get(id: string): Project | null {
      const row = db.prepare("SELECT * FROM projects WHERE id=?").get(id) as Record<string, any> | undefined;
      return row ? toApi(row) : null;
    },
    create(data: { name: string; description?: string }): Project {
      const name = (data.name || "").trim();
      if (!name) throw new Error("项目名不能为空");
      const exists = db.prepare("SELECT id FROM projects WHERE name=?").get(name);
      if (exists) throw new Error("项目名已存在");
      const id = createId();
      const ts = now();
      db.prepare(`INSERT INTO projects (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`)
        .run(id, name, data.description || "", ts, ts);
      return toApi(db.prepare("SELECT * FROM projects WHERE id=?").get(id) as Record<string, any>);
    },
    update(id: string, data: Partial<{ name: string; description: string }>): Project | null {
      const existing = db.prepare("SELECT * FROM projects WHERE id=?").get(id) as Record<string, any> | undefined;
      if (!existing) return null;
      const name = data.name !== undefined ? data.name.trim() : existing.name;
      if (data.name !== undefined) {
        const conflict = db.prepare("SELECT id FROM projects WHERE name=? AND id<>?").get(name, id);
        if (conflict) throw new Error("项目名已存在");
      }
      db.prepare("UPDATE projects SET name=?, description=?, updated_at=? WHERE id=?")
        .run(name, data.description !== undefined ? data.description : existing.description || "", now(), id);
      return toApi(db.prepare("SELECT * FROM projects WHERE id=?").get(id) as Record<string, any>);
    },
    remove(id: string): boolean {
      const row = db.prepare("SELECT name FROM projects WHERE id=?").get(id) as { name: string } | undefined;
      if (!row) return false;
      if (row.name === "默认项目") throw new Error("默认项目不可删除");
      // FIX-F0：项目删除必须级联清理其下全部业务数据（此前只删 projects 一行，
      // 接口/用例/套件/UI/APP/元素/环境等全部残留成永久孤儿——假删除）。
      // 动态扫描所有含 project_id 列的表，事务内逐表清理，未来新增表自动覆盖。
      const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as Array<{ name: string }>)
        .map((t) => t.name);
      db.exec("BEGIN");
      try {
        for (const table of tables) {
          const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
          if (cols.some((c) => c.name === "project_id")) {
            db.prepare(`DELETE FROM ${table} WHERE project_id=?`).run(id);
          }
        }
        db.prepare("DELETE FROM projects WHERE id=?").run(id);
        db.exec("COMMIT");
      } catch (err) {
        try { db.exec("ROLLBACK"); } catch { /* 事务未激活 */ }
        throw err;
      }
      return true;
    },
  };
}
