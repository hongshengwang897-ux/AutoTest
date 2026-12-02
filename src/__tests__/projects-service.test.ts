import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { projectsService } from "../api/services/projects";

describe("projectsService", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("lists projects", async () => {
    (fetch as any).mockResolvedValue({
      ok: true, status: 200,
      json: async () => ({ items: [{ id: "p1", name: "默认项目" }] }),
    });
    const res = await projectsService.list();
    expect(res.ok).toBe(true);
    expect(res.data.items[0].name).toBe("默认项目");
    expect(fetch).toHaveBeenCalledWith("/api/projects", expect.objectContaining({ method: "GET" }));
  });

  it("creates a project with JSON body", async () => {
    (fetch as any).mockResolvedValue({
      ok: true, status: 201,
      json: async () => ({ id: "p2", name: "新项目" }),
    });
    const res = await projectsService.create({ name: "新项目" });
    expect(res.ok).toBe(true);
    const call = (fetch as any).mock.calls[0];
    expect(call[0]).toBe("/api/projects");
    expect(call[1].method).toBe("POST");
    expect(JSON.parse(call[1].body)).toEqual({ name: "新项目" });
  });
});
