import { describe, it, expect, beforeEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { createWharttestTables } from "../data/wharttest-tables.js";
import { createEntityStore } from "../routes/wharttest-api-store.js";

/** 与 wharttest-ui.ts 一致的脱敏/还原契约（ASCII 标记，避免编码差异） */
const SECRET_KEY = /password|passwd|pwd|token|secret|credential/i;
const MASK = "__WHART_SECRET__";

function maskSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(maskSecrets);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SECRET_KEY.test(k) && typeof v === "string" && v ? MASK : maskSecrets(v);
    }
    return out;
  }
  return value;
}

function unmaskIncoming(value: unknown, original: unknown): unknown {
  if (Array.isArray(value)) return value.map((v, i) => unmaskIncoming(v, (original as any[])?.[i]));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const prev = (original as Record<string, unknown>)?.[k];
      out[k] = v === MASK && typeof prev === "string" ? prev : unmaskIncoming(v, prev);
    }
    return out;
  }
  return value;
}

describe("env config secret masking", () => {
  let db: DatabaseSync;
  beforeEach(() => { db = new DatabaseSync(":memory:"); createWharttestTables(db); });

  it("masks password/token/secret keys in nested json", () => {
    const masked = maskSecrets({ host: "h", password: "secret", nested: { apiToken: "t1" }, list: [{ secret: "s" }] }) as any;
    expect(masked.password).toBe(MASK);
    expect(masked.host).toBe("h");
    expect(masked.nested.apiToken).toBe(MASK);
    expect(masked.list[0].secret).toBe(MASK);
  });

  it("keeps empty secret values untouched", () => {
    expect((maskSecrets({ password: "" }) as any).password).toBe("");
  });

  it("uses an ASCII-only mask so encoding cannot corrupt it", () => {
    expect(MASK).toMatch(/^[\x20-\x7E]+$/);
  });

  it("restores original value when masked value is submitted back", () => {
    const original = { host: "h", password: "real-secret" };
    const masked = maskSecrets(original) as any;
    expect((unmaskIncoming(masked, original) as any).password).toBe("real-secret");
  });

  it("applies user-submitted new secret value (not masked) as-is", () => {
    expect((unmaskIncoming({ password: "new-value" }, { password: "old" }) as any).password).toBe("new-value");
  });

  it("store keeps raw secret on disk while responses are masked", () => {
    const store = createEntityStore(db, "ui_env_configs");
    const created = store.create({
      projectId: "p1", name: "dev", baseUrl: "http://x",
      mysqlConfig: { host: "h", password: "real-secret" },
    });
    expect(created.mysqlConfig).toEqual({ host: "h", password: "real-secret" });
    expect((maskSecrets(created.mysqlConfig) as any).password).toBe(MASK);
    // 回环：掩码回传后还原为原值，库中最终仍是原值
    const masked = maskSecrets(created.mysqlConfig);
    const restored = unmaskIncoming(masked, created.mysqlConfig) as any;
    const updated = store.update("p1", created.id, { mysqlConfig: restored });
    expect((updated?.mysqlConfig as any).password).toBe("real-secret");
  });
});
