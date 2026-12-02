// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { emptyInterfaceData, validateInterfaceData } from "../components/InterfaceDataEditor";

describe("interface data editor", () => {
  it("provides a complete empty snapshot", () => {
    const d = emptyInterfaceData();
    expect(d.method).toBe("GET");
    expect(d.validators).toEqual([]);
    expect(d.headers).toEqual([]);
    expect(d.extract).toEqual([]);
    expect(d.setupHooks).toEqual([]);
  });
  it("rejects empty url", () => {
    expect(validateInterfaceData(emptyInterfaceData()).ok).toBe(false);
    expect(validateInterfaceData({ ...emptyInterfaceData(), url: "/api" }).ok).toBe(true);
  });
});
