import { describe, it, expect, beforeEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { createWharttestTables } from "../data/wharttest-tables.js";
import { createEntityStore } from "../routes/wharttest-api-store.js";
import { buildConstraintSnapshot, parseInterfaceBody } from "../wharttest/interface-detail.js";

describe("interface detail helpers", () => {
  let db: DatabaseSync;
  beforeEach(() => { db = new DatabaseSync(":memory:"); createWharttestTables(db); });

  it("parses interface body into structured form", () => {
    const body = parseInterfaceBody(JSON.stringify({ type: "json", content: '{"a":1}' }));
    expect(body.type).toBe("json");
    expect(body.content).toBe('{"a":1}');
  });

  it("parses raw json body without type wrapper", () => {
    const body = parseInterfaceBody(JSON.stringify({ a: 1 }));
    expect(body.type).toBe("json");
    expect(typeof body.content).toBe("string");
  });

  it("falls back to none type for empty body", () => {
    expect(parseInterfaceBody("").type).toBe("none");
    expect(parseInterfaceBody("{}").type).toBe("none");
  });

  it("builds constraint snapshot from swagger operation", () => {
    const snapshot = buildConstraintSnapshot({
      method: "post",
      path: "/users/{id}",
      operation: {
        summary: "创建",
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
          { name: "page", in: "query", schema: { type: "integer" } },
          { name: "X-Token", in: "header", schema: { type: "string" } },
        ],
        requestBody: { content: { "application/json": { schema: { type: "object", properties: { name: { type: "string" } } } } } },
        responses: { "200": { description: "OK" } },
      },
      documentFormat: "openapi",
      documentVersion: "3.0.0",
      documentName: "demo.json",
    });
    expect(snapshot.matched).toBe(true);
    expect(snapshot.document_format).toBe("openapi");
    expect(snapshot.constraints.params.path).toHaveLength(1);
    expect(snapshot.constraints.params.path[0].name).toBe("id");
    expect(snapshot.constraints.params.query[0].name).toBe("page");
    expect(snapshot.constraints.params.header[0].name).toBe("X-Token");
    expect(snapshot.constraints.body_fields.length).toBeGreaterThan(0);
    expect(snapshot.constraints.response).toBeTruthy();
  });

  it("stores constraint snapshot on interface row", () => {
    const store = createEntityStore(db, "api_interfaces");
    const snapshot = buildConstraintSnapshot({
      method: "get", path: "/x", operation: { summary: "X" },
      documentFormat: "swagger", documentVersion: "2.0", documentName: "a.yaml",
    });
    const created = store.create({ projectId: "p1", name: "x", constraints: JSON.stringify(snapshot) });
    const fetched = store.get("p1", created.id);
    expect((fetched?.constraints as any).matched).toBe(true);
    expect((fetched?.constraints as any).document_name).toBe("a.yaml");
  });
});
