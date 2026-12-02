import { describe, it, expect } from "vitest";
import {
  parseCurlCommand,
  parseSwaggerDocument,
  parseHarDocument,
  parsePostmanCollectionDoc,
  parseMarkdownApiDoc,
  parseInsomniaDocument,
  detectImportType,
  stripBaseUrl,
} from "../api-doc-parsers.js";

/** KeyValueItem 带 id（业务需要），断言时只比较关键字段 */
const kvOf = (items: any[] | undefined) => (items || []).map((x) => ({ key: x.key, value: x.value, enabled: x.enabled }));

describe("parseCurlCommand", () => {
  it("parses method, url, headers and body", () => {
    const curl = `curl -X POST 'https://api.example.com/v1/login' -H 'Content-Type: application/json' -H 'X-Token: abc' -d '{"user":"a","pwd":"b"}'`;
    const result = parseCurlCommand(curl);
    expect(result).toHaveLength(1);
    expect(result[0].method).toBe("POST");
    expect(result[0].url).toBe("https://api.example.com/v1/login");
    expect(kvOf(result[0].headers)).toEqual([
      { key: "Content-Type", value: "application/json", enabled: true },
      { key: "X-Token", value: "abc", enabled: true },
    ]);
    expect(result[0].body).toContain('"user"');
  });

  it("defaults to GET and supports -I / --data-raw", () => {
    expect(parseCurlCommand("curl https://a.com/x")[0].method).toBe("GET");
    const r = parseCurlCommand(`curl --data-raw '{"a":1}' https://a.com/y`);
    expect(r[0].method).toBe("POST");
    expect(r[0].body).toContain('"a"');
  });

  it("extracts query params from url", () => {
    const r = parseCurlCommand("curl 'https://a.com/x?page=1&size=20'");
    expect(kvOf(r[0].params)).toEqual([
      { key: "page", value: "1", enabled: true },
      { key: "size", value: "20", enabled: true },
    ]);
  });
});

describe("parseSwaggerDocument", () => {
  const doc = {
    openapi: "3.0.0",
    info: { title: "Demo", version: "1.0" },
    paths: {
      "/users": {
        get: { summary: "获取用户列表", tags: ["用户"], parameters: [{ name: "page", in: "query", schema: { type: "integer" } }] },
        post: { summary: "创建用户", tags: ["用户"], requestBody: { content: { "application/json": { schema: { type: "object" } } } } },
      },
      "/users/{id}": { get: { summary: "获取用户", parameters: [{ name: "id", in: "path", schema: { type: "string" } }] } },
    },
  };

  it("parses paths into interfaces", () => {
    const res = parseSwaggerDocument(doc);
    expect(res.length).toBe(3);
    const get = res.find((i) => i.method === "GET" && i.url.includes("/users") && !i.url.includes("{id}"))!;
    expect(get.name).toBe("获取用户列表");
    expect(get.url).toBe("/users");
    expect(kvOf(get.params)).toEqual([{ key: "page", value: "", enabled: true }]);
    expect(get.moduleName).toBe("用户");
  });

  it("keeps path params in url and lists them", () => {
    const res = parseSwaggerDocument(doc);
    const one = res.find((i) => i.url.includes("{id}"))!;
    expect(one.url).toBe("/users/{id}");
    expect(kvOf(one.pathParams)).toEqual([{ key: "id", value: "", enabled: true }]);
  });

  it("supports swagger 2.0 definitions body params", () => {
    const res = parseSwaggerDocument({
      swagger: "2.0",
      paths: { "/a": { get: { parameters: [{ name: "q", in: "query", type: "string" }, { name: "X", in: "header", type: "string" }] } } },
    });
    expect(kvOf(res[0].params)).toEqual([{ key: "q", value: "", enabled: true }]);
    expect(kvOf(res[0].headers)).toEqual([{ key: "X", value: "", enabled: true }]);
  });

  it("prefixes relative paths with servers[0].url (OpenAPI 3)", () => {
    const res = parseSwaggerDocument({
      openapi: "3.0.0",
      servers: [{ url: "https://api.env.com/v1" }],
      paths: { "/users": { get: { summary: "U" } } },
    });
    expect(res[0].url).toBe("https://api.env.com/v1/users");
  });

  it("prefixes relative paths with host+basePath (Swagger 2)", () => {
    const res = parseSwaggerDocument({
      swagger: "2.0", host: "api.env.com", basePath: "/v2", schemes: ["https"],
      paths: { "/users": { get: {} } },
    });
    expect(res[0].url).toBe("https://api.env.com/v2/users");
  });
});

describe("parseHarDocument", () => {
  it("parses entries", () => {
    const har = {
      log: {
        entries: [
          { request: { method: "GET", url: "https://a.com/x?k=1", headers: [{ name: "H", value: "v" }], queryString: [{ name: "k", value: "1" }], postData: { mimeType: "application/json", text: "{}" } } },
        ],
      },
    };
    const res = parseHarDocument(har);
    expect(res).toHaveLength(1);
    expect(res[0].method).toBe("GET");
    expect(res[0].url).toBe("https://a.com/x");
    expect(kvOf(res[0].params)).toEqual([{ key: "k", value: "1", enabled: true }]);
    expect(kvOf(res[0].headers)).toEqual([{ key: "H", value: "v", enabled: true }]);
  });
});

describe("parsePostmanCollectionDoc", () => {
  it("flattens folders into interfaces", () => {
    const col = {
      info: { name: "C" },
      item: [
        { name: "登录", request: { method: "POST", url: { raw: "https://a.com/login" }, header: [{ key: "H", value: "v" }], body: { mode: "raw", raw: '{"a":1}' } } },
        { name: "F", item: [{ name: "子", request: { method: "GET", url: "https://a.com/s" } }] },
      ],
    };
    const res = parsePostmanCollectionDoc(col);
    expect(res).toHaveLength(2);
    expect(res[0].name).toBe("登录");
    expect(res[0].moduleName).toBe("C");
    expect(res[1].moduleName).toBe("F");
  });
});

describe("parseMarkdownApiDoc", () => {
  it("parses method + path headings", () => {
    const md = `# 用户接口\n\n## GET /api/users\n\n获取用户列表\n\n## POST /api/users\n\n创建用户\n`;
    const res = parseMarkdownApiDoc(md);
    expect(res).toHaveLength(2);
    expect(res[0].method).toBe("GET");
    expect(res[0].url).toBe("/api/users");
    expect(res[0].description).toContain("获取用户列表");
  });
});

describe("parseInsomniaDocument", () => {
  it("parses resources", () => {
    const doc = { _type: "export", resources: [{ name: "R", request: { method: "POST", url: "https://a.com/r", headers: [{ name: "H", value: "v" }], body: { text: "{}" } } }] };
    const res = parseInsomniaDocument(doc);
    expect(res).toHaveLength(1);
    expect(res[0].method).toBe("POST");
    expect(kvOf(res[0].headers)).toEqual([{ key: "H", value: "v", enabled: true }]);
  });
});

describe("detectImportType", () => {
  it("detects by content shape", () => {
    expect(detectImportType(JSON.stringify({ openapi: "3.0.0" }))).toBe("swagger");
    expect(detectImportType(JSON.stringify({ swagger: "2.0" }))).toBe("swagger");
    expect(detectImportType(JSON.stringify({ info: { name: "c" }, item: [] }))).toBe("postman");
    expect(detectImportType(JSON.stringify({ log: { entries: [] } }))).toBe("har");
    expect(detectImportType(JSON.stringify({ _type: "export", resources: [] }))).toBe("insomnia");
    expect(detectImportType("curl -X GET https://a.com")).toBe("curl");
  });
});

describe("stripBaseUrl", () => {
  it("removes origin keeping path and query", () => {
    expect(stripBaseUrl("https://a.com/api/x?y=1")).toBe("/api/x?y=1");
    expect(stripBaseUrl("/api/x")).toBe("/api/x");
  });
});
