import { describe, it, expect, beforeEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { createWharttestTables } from "../data/wharttest-tables.js";
import { parseApiDocument, stripBaseUrl } from "../api-doc-parsers.js";
import { exportApiDocument } from "../api-doc-exporters.js";

/**
 * 导入落库与导出的行为契约（内存库，不依赖 Express）：
 * 导入 → 写入 api_modules + api_interfaces；导出 → 产出可再次解析的文档。
 */
describe("api document import/export round trip", () => {
  let db: DatabaseSync;
  beforeEach(() => { db = new DatabaseSync(":memory:"); createWharttestTables(db); });

  it("imports swagger into modules and interfaces", () => {
    const doc = {
      openapi: "3.0.0",
      paths: {
        "/login": { post: { summary: "登录", tags: ["认证"] } },
        "/users": { get: { summary: "用户列表", tags: ["用户"] } },
      },
    };
    const parsed = parseApiDocument(JSON.stringify(doc), "swagger");
    expect(parsed).toHaveLength(2);

    // 落库：先建模块再写接口
    const ts = new Date().toISOString();
    for (const item of parsed) {
      const moduleId = `mod-${item.moduleName}`;
      db.prepare(`INSERT INTO api_modules (id, project_id, name, parent_id, level, sort_order, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)`)
        .run(moduleId, "p1", item.moduleName, "", 1, 1, ts, ts);
      db.prepare(`INSERT INTO api_interfaces (id, project_id, module_id, name, type, method, url, headers, params, path_params, body, sql_method, sql, sql_params, sql_size, status, constraints, file_ids, created_at, updated_at)
                  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(`if-${item.name}`, "p1", moduleId, item.name, "http", item.method, item.url,
          "[]", "[]", "[]", "{}", "", "", "[]", 0, "自测中", "{}", "[]", ts, ts);
    }

    const modules = db.prepare("SELECT name FROM api_modules WHERE project_id=?").all("p1") as any[];
    const interfaces = db.prepare("SELECT name, method, url FROM api_interfaces WHERE project_id=?").all("p1") as any[];
    expect(modules.map((m) => m.name).sort()).toEqual(["用户", "认证"]);
    expect(interfaces).toHaveLength(2);
  });

  it("exports to openapi json that can be re-imported", () => {
    const interfaces = [{
      name: "登录", description: "", method: "POST", url: "/api/login",
      headers: [{ key: "Content-Type", value: "application/json", enabled: true }],
      params: [], pathParams: [], bodyType: "json", body: '{"a":1}', moduleName: "认证",
    }];
    const { content, filename } = exportApiDocument(interfaces as any, "json");
    expect(filename).toBe("openapi.json");
    const doc = JSON.parse(content);
    expect(doc.paths["/api/login"].post.summary).toBe("登录");
    // 导出 → 再导入，接口可被解析回来
    const reparsed = parseApiDocument(content, "swagger");
    expect(reparsed).toHaveLength(1);
    expect(reparsed[0].method).toBe("POST");
    expect(reparsed[0].url).toBe("/api/login");
  });

  it("exports to yaml containing the path", () => {
    const interfaces = [{
      name: "用户", description: "", method: "GET", url: "/api/users",
      headers: [], params: [], pathParams: [], bodyType: "none", body: "", moduleName: "用户",
    }];
    const { content, filename } = exportApiDocument(interfaces as any, "yaml");
    expect(filename).toBe("openapi.yaml");
    expect(content).toContain("/api/users");
  });

  it("exports yapi format with module grouping", () => {
    const interfaces = [{
      name: "登录", description: "", method: "POST", url: "/api/login",
      headers: [], params: [], pathParams: [], bodyType: "none", body: "", moduleName: "认证",
    }];
    const { content } = exportApiDocument(interfaces as any, "yapi");
    const doc = JSON.parse(content);
    expect(doc.list[0].name).toBe("认证");
    expect(doc.list[0].apis[0].method).toBe("POST");
  });

  it("strips base url when requested", () => {
    expect(stripBaseUrl("https://api.example.com/v1/users?page=1")).toBe("/v1/users?page=1");
  });
});
