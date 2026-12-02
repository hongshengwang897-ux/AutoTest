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
      return db.prepare("DELETE FROM projects WHERE id=?").run(id).changes > 0;
    },
  };
}
