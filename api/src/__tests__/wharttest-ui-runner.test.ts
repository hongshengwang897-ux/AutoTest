import { describe, it, expect } from "vitest";
import { pickActuator, redactEnvSnapshot, availableSlots } from "../routes/wharttest-ui-runner.js";

/** 与前端 Actuator 形状一致（camelCase），供 runner 纯函数测试使用 */
interface ActuatorLike {
  id: string; projectId: string; name: string;
  supportedBrowsers: string[]; defaultBrowser: string;
  supportsHeaded: boolean; supportsHeadless: boolean;
  maxSlots: number; busySlots: number; isOpen: boolean;
  version: string; labels: string[]; os: string; lastHeartbeat: string;
}

function makeActuator(over: Partial<ActuatorLike> = {}): ActuatorLike {
  return {
    id: "a1", projectId: "p1", name: "local",
    supportedBrowsers: ["chromium"], defaultBrowser: "chromium",
    supportsHeaded: true, supportsHeadless: true,
    maxSlots: 2, busySlots: 0, isOpen: true,
    version: "", labels: ["linux"], os: "linux", lastHeartbeat: "",
    ...over,
  };
}

describe("availableSlots", () => {
  it("returns max minus busy, never below 0", () => {
    expect(availableSlots({ maxSlots: 2, busySlots: 1 })).toBe(1);
    expect(availableSlots({ maxSlots: 2, busySlots: 5 })).toBe(0);
  });
});

describe("pickActuator", () => {
  it("matches by explicit browser", () => {
    const acts = [makeActuator({ supportedBrowsers: ["firefox"] })];
    expect(pickActuator(acts, { browser: "firefox" })).not.toBeNull();
    expect(pickActuator(acts, { browser: "chromium" })).toBeNull();
  });

  it("falls back to defaultBrowser when browser not passed", () => {
    const acts = [makeActuator({ supportedBrowsers: ["chromium"], defaultBrowser: "chromium" })];
    expect(pickActuator(acts, {})).not.toBeNull();
  });

  it("honours headless requirement", () => {
    const headlessOnly = [makeActuator({ supportsHeadless: true, supportsHeaded: false })];
    expect(pickActuator(headlessOnly, { headless: true })).not.toBeNull();
    expect(pickActuator(headlessOnly, { headless: false })).toBeNull();
    const headedOnly = [makeActuator({ supportsHeadless: false, supportsHeaded: true })];
    expect(pickActuator(headedOnly, { headless: false })).not.toBeNull();
    expect(pickActuator(headedOnly, { headless: true })).toBeNull();
  });

  it("ignores headless constraint when undefined", () => {
    const any = [makeActuator({ supportsHeadless: false, supportsHeaded: false })];
    expect(pickActuator(any, {})).not.toBeNull();
  });

  it("requires all labels to be present", () => {
    const acts = [makeActuator({ labels: ["linux", "gpu"] })];
    expect(pickActuator(acts, { labels: ["linux"] })).not.toBeNull();
    expect(pickActuator(acts, { labels: ["linux", "gpu"] })).not.toBeNull();
    expect(pickActuator(acts, { labels: ["linux", "mac"] })).toBeNull();
  });

  it("requires a free slot and open state", () => {
    expect(pickActuator([makeActuator({ maxSlots: 1, busySlots: 1 })], {})).toBeNull();
    expect(pickActuator([makeActuator({ isOpen: false })], {})).toBeNull();
  });

  it("returns null when nothing matches", () => {
    expect(pickActuator([], {})).toBeNull();
  });
});

describe("redactEnvSnapshot", () => {
  it("masks mysql_config.password and secret-ish extra_config keys", () => {
    const env = {
      name: "prod", baseUrl: "http://x",
      mysql_config: { host: "db", password: "s3cret" },
      extra_config: { apiToken: "t", dbPassword: "p", region: "cn" },
    };
    const out = redactEnvSnapshot(env);
    expect(out.mysql_config.password).toBe("***");
    expect(out.mysql_config.host).toBe("db");
    expect(out.extra_config.apiToken).toBe("***");
    expect(out.extra_config.dbPassword).toBe("***");
    expect(out.extra_config.region).toBe("cn");
  });

  it("deep-copies so mutation does not affect the input", () => {
    const env = { mysql_config: { password: "x" }, extra_config: {} };
    const out = redactEnvSnapshot(env);
    out.mysql_config.password = "***";
    expect(env.mysql_config.password).toBe("x");
  });

  it("handles null/undefined input", () => {
    expect(redactEnvSnapshot(null)).toEqual({});
    expect(redactEnvSnapshot(undefined)).toEqual({});
  });
});
