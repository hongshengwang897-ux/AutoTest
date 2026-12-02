import { describe, it, expect } from "vitest";
import { buildOpenApiDocument, buildPostmanCollection, buildYApiDocument, buildApifoxDocument, toYaml } from "../api-doc-exporters.js";

const interfaces = [
  {
    name: "登录", description: "用户登录", method: "POST", url: "/api/login",
    headers: [{ key: "Content-Type", value: "application/json", enabled: true }],
    params: [{ key: "v", value: "1", enabled: true }],
    pathParams: [], bodyType: "json", body: '{"a":1}', moduleName: "用户",
  },
  {
    name: "用户详情", description: "", method: "GET", url: "/api/users/{id}",
    headers: [], params: [], pathParams: [{ key: "id", value: "", enabled: true }],
    bodyType: "none", body: "", moduleName: "用户",
  },
];

describe("buildOpenApiDocument", () => {
  it("groups paths by module and preserves methods", () => {
    const doc = buildOpenApiDocument(interfaces as any);
    expect(doc.openapi).toBe("3.0.0");
    expect(doc.info.title).toBeTruthy();
    expect(Object.keys(doc.paths)).toContain("/api/login");
    expect(doc.paths["/api/login"].post.summary).toBe("登录");
    expect(doc.paths["/api/users/{id}"].get.parameters[0].name).toBe("id");
    expect(doc.paths["/api/users/{id}"].get.parameters[0].in).toBe("path");
  });

  it("marks query params in parameters", () => {
    const doc = buildOpenApiDocument(interfaces as any);
    const params = doc.paths["/api/login"].post.parameters;
    expect(params.some((p: any) => p.name === "v" && p.in === "query")).toBe(true);
  });

  it("includes requestBody for json bodies", () => {
    const doc = buildOpenApiDocument(interfaces as any);
    expect(doc.paths["/api/login"].post.requestBody.content["application/json"]).toBeTruthy();
  });
});

describe("buildPostmanCollection", () => {
  it("builds items with folders per module", () => {
    const col = buildPostmanCollection(interfaces as any, "My API");
    expect(col.info.name).toBe("My API");
    expect(Array.isArray(col.item)).toBe(true);
    expect(col.item.length).toBeGreaterThan(0);
  });
});

describe("buildYApiDocument", () => {
  it("builds list/apis structure", () => {
    const doc = buildYApiDocument(interfaces as any);
    expect(Array.isArray(doc.list)).toBe(true);
    expect(doc.list[0].apis.length).toBe(2);
    expect(doc.list[0].apis[0].method).toBe("POST");
  });
});

describe("buildApifoxDocument", () => {
  it("wraps openapi with apifox marker", () => {
    const doc = buildApifoxDocument(interfaces as any);
    expect(doc.openapi).toBe("3.0.0");
    expect(doc["x-apifox"]).toBeTruthy();
  });
});

describe("toYaml", () => {
  it("serializes nested objects to yaml text", () => {
    const yaml = toYaml({ a: 1, b: { c: "x" }, d: [{ e: 2 }] });
    expect(yaml).toContain("a: 1");
    expect(yaml).toContain("c: x");
    expect(yaml).toContain("- e: 2");
  });
});
