// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { IMPORT_FORMATS } from "@/components/ui/ImportDialog";
import { EXPORT_FORMATS } from "@/components/ui/ExportMenu";
import { wharttestService } from "@/api/services";

describe("api document import/export frontend contract", () => {
  beforeEach(() => { vi.stubGlobal("fetch", vi.fn()); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("offers the WHartTest import formats", () => {
    const values = IMPORT_FORMATS.map((f) => f.value);
    expect(values).toContain("swagger");
    expect(values).toContain("postman");
    expect(values).toContain("har");
    expect(values).toContain("markdown");
    expect(values).toContain("insomnia");
    expect(values).toContain("apidoc");
    expect(values).toContain("apifox");
    expect(values).toContain("apipost");
    expect(values).toContain("yapi");
    expect(values).toContain("apizza");
    expect(values).toContain("eolink");
    expect(values).toContain("swagger-url");
    expect(values).toContain("curl");
  });

  it("offers the WHartTest export formats", () => {
    expect(EXPORT_FORMATS.map((f) => f.value)).toEqual(["json", "yaml", "apifox", "apipost", "yapi"]);
  });

  it("posts import payload with WHartTest field names", async () => {
    (fetch as any).mockResolvedValue({
      ok: true, status: 200,
      json: async () => ({ created_count: 2, updated_count: 0, skipped_count: 0, module_count: 1, imported_ids: [], created_environments: [] }),
    });
    const res = await wharttestService.importApiDocument({
      projectId: "p1", sourceType: "swagger", content: "{}", stripBaseUrl: true, createEnvironments: true,
    });
    expect(res.ok).toBe(true);
    expect(res.data.created_count).toBe(2);
    const [url, init] = (fetch as any).mock.calls[0];
    expect(url).toBe("/api/wharttest/api/interfaces/import");
    const body = JSON.parse(init.body);
    expect(body.source_type).toBe("swagger");
    expect(body.strip_base_url).toBe(true);
    expect(body.create_environments).toBe(true);
    expect(body.projectId).toBe("p1");
  });

  it("downloads export blob with filename from content-disposition", async () => {
    (fetch as any).mockResolvedValue({
      ok: true, status: 200,
      headers: { get: () => 'attachment; filename="openapi.yaml"' },
      blob: async () => new Blob(["x"]),
    });
    const res = await wharttestService.exportApiDocument("p1", "yaml");
    expect(res.ok).toBe(true);
    expect(res.filename).toBe("openapi.yaml");
    const [url] = (fetch as any).mock.calls[0];
    expect(url).toContain("export_format=yaml");
    expect(url).toContain("projectId=p1");
  });
});
