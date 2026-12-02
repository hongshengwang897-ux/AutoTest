// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { toDraft } from "@/components/api/InterfaceDetail";
import { LOCATOR_TYPES } from "@/components/ui/ElementDrawer";
import { wharttestService } from "@/api/services";

describe("WHartTest-style interface detail (frontend contract)", () => {
  const row = {
    id: "i1", projectId: "p1", sourceId: "", sourceTable: "", createdAt: "", updatedAt: "",
    moduleId: "m1", name: "登录", type: "http", method: "POST", url: "/api/login",
    headers: [{ key: "H", value: "v", enabled: true }], params: [], pathParams: [],
    body: JSON.stringify({ type: "json", content: '{"a":1}' }), sqlMethod: "", sql: "",
    sqlParams: [], sqlSize: 0, status: "自测中", constraints: "{}", fileIds: [],
  };

  it("builds a draft from an interface row", () => {
    const draft = toDraft(row as any);
    expect(draft.name).toBe("登录");
    expect(draft.method).toBe("POST");
    expect(draft.url).toBe("/api/login");
    expect(draft.headers).toHaveLength(1);
    expect(draft.body.type).toBe("json");
  });

  it("treats empty body as none", () => {
    const draft = toDraft({ ...row, body: "{}" } as any);
    expect(draft.body.type).toBe("none");
  });

  it("exposes the 9 WHartTest locator types", () => {
    expect(LOCATOR_TYPES.map((t) => t.value)).toEqual([
      "xpath", "css", "text", "role", "label", "placeholder", "test_id", "id", "name",
    ]);
  });

  it("posts interface run payload to the run endpoint", async () => {
    vi.stubGlobal("fetch", vi.fn());
    (fetch as any).mockResolvedValue({
      ok: true, status: 200,
      json: async () => ({ status_code: 200, elapsed: 12, response: { content: "{}", content_size: 2, headers: {} }, request: {}, validation_results: [], extracted_variables: {}, error_message: "", status: "success" }),
    });
    const res = await wharttestService.runInterface("i1", "p1", { environmentId: "e1", method: "POST", url: "/api/login", validators: [{ eq: ["status_code", 200] }] });
    expect(res.ok).toBe(true);
    expect(res.data.status_code).toBe(200);
    const [url, init] = (fetch as any).mock.calls[0];
    expect(url).toBe("/api/wharttest/api/interfaces/i1/run");
    const body = JSON.parse(init.body);
    expect(body.environmentId).toBe("e1");
    expect(body.validators[0].eq).toEqual(["status_code", 200]);
  });

  it("calls batch delete endpoint for ui elements", async () => {
    vi.stubGlobal("fetch", vi.fn());
    (fetch as any).mockResolvedValue({
      ok: true, status: 200,
      json: async () => ({ ok: true, deleted: 2, deleted_ids: ["a", "b"], skipped: 1, skipped_ids: ["c"] }),
    });
    const res = await wharttestService.batchDeleteUiElements("p1", ["a", "b", "c"]);
    expect(res.ok).toBe(true);
    expect(res.data.deleted).toBe(2);
    expect(res.data.skipped).toBe(1);
    const [url] = (fetch as any).mock.calls[0];
    expect(url).toBe("/api/wharttest/ui/elements/batch-delete");
  });
});
