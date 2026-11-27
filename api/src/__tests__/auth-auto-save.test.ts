import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { startAuthWatch, stopAuthWatch } from "../auth-auto-save.js";
import { readAuthState, deleteAuthState, saveAuthState } from "../auth-state.js";

/** 模拟 BrowserContext：storageState() 返回可变内容 */
function fakeContext(initial: any) {
  let state = initial;
  return {
    set(v: any) { state = v; },
    storageState: async () => state,
    isClosed: () => false,
  } as any;
}

/** 每个测试文件实例（src / dist 会同时跑）使用独立 key，避免相互干扰 */
const HOST = `auth-auto-save-${process.pid}-${Math.random().toString(36).slice(2, 8)}.test.example`;
let sessionCounter = 0;
const nextSession = () => `auth-auto-save-session-${process.pid}-${++sessionCounter}`;

describe("登录态自动保存（变化检测）", () => {
  beforeEach(() => { deleteAuthState(HOST); });
  afterEach(() => { deleteAuthState(HOST); });

  it("login 态变化时自动落盘，相同状态不重复写", async () => {
    const sid = nextSession();
    const ctx = fakeContext({ cookies: [{ name: "session", value: "v1", domain: HOST, path: "/" }], origins: [] });
    const onSaved = vi.fn();
    startAuthWatch(sid, ctx, () => `https://${HOST}/`, onSaved);

    // 等待轮询首次检测到初始状态并保存（轮询间隔 1.5s）
    await new Promise((r) => setTimeout(r, 1800));
    expect(readAuthState(HOST)).not.toBeNull();
    expect(readAuthState(HOST)!.cookies[0].value).toBe("v1");
    expect(onSaved).toHaveBeenCalledTimes(1);

    // 状态变化：cookie 值更新
    ctx.set({ cookies: [{ name: "session", value: "v2", domain: HOST, path: "/" }], origins: [] });
    await new Promise((r) => setTimeout(r, 1800));
    expect(readAuthState(HOST)!.cookies[0].value).toBe("v2");
    expect(onSaved).toHaveBeenCalledTimes(2);

    // 无变化：不应再次写
    await new Promise((r) => setTimeout(r, 1800));
    expect(onSaved).toHaveBeenCalledTimes(2);

    await stopAuthWatch(sid);
  }, 15000);

  it("已有保存状态时以其为基线，注入后不重复写", async () => {
    const sid = nextSession();
    const baseline = { cookies: [{ name: "session", value: "base", domain: HOST, path: "/" }], origins: [] };
    saveAuthState(HOST, baseline as any, `https://${HOST}/`);
    const ctx = fakeContext(baseline);
    const onSaved = vi.fn();
    startAuthWatch(sid, ctx, () => `https://${HOST}/`, onSaved);

    await new Promise((r) => setTimeout(r, 1800));
    expect(onSaved).not.toHaveBeenCalled();

    // localStorage 变化也应触发保存（覆盖 cookie 与 localStorage 两类）
    ctx.set({
      cookies: baseline.cookies,
      origins: [{ origin: `https://${HOST}`, localStorage: [{ name: "token", value: "t1" }] }],
    });
    await new Promise((r) => setTimeout(r, 1800));
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(readAuthState(HOST)!.origins[0].localStorage[0].value).toBe("t1");

    await stopAuthWatch(sid);
  }, 15000);

  it("访问过程中跳转到其他域名时按新域名保存，不写回初始域名", async () => {
    const sid = nextSession();
    const firstHost = `first-${HOST}`;
    const secondHost = `second-${HOST}`;
    let currentUrl = `https://${firstHost}/`;
    const ctx = fakeContext({
      cookies: [{ name: "session", value: "v1", domain: secondHost, path: "/" }], origins: [],
    });
    const onSaved = vi.fn();
    startAuthWatch(sid, ctx, () => currentUrl, onSaved);

    currentUrl = `https://${secondHost}/`;
    await new Promise((r) => setTimeout(r, 1800));
    expect(readAuthState(secondHost)).not.toBeNull();
    expect(readAuthState(secondHost)!.cookies[0].value).toBe("v1");
    expect(readAuthState(firstHost)).toBeNull();

    await stopAuthWatch(sid);
    deleteAuthState(firstHost);
    deleteAuthState(secondHost);
  }, 15000);

  it("访客(guest)状态不保存，登录成功后才保存", async () => {
    const sid = nextSession();
    const guest = {
      cookies: [{ name: "platform", value: "v2", domain: HOST, path: "/" }],
      origins: [{ origin: `https://${HOST}`, localStorage: [
        { name: "fga-site", value: JSON.stringify({ authority: "guest", user: {}, temp: {} }) },
      ] }],
    };
    const ctx = fakeContext(guest);
    const onSaved = vi.fn();
    startAuthWatch(sid, ctx, () => `https://${HOST}/`, onSaved);

    await new Promise((r) => setTimeout(r, 1800));
    // 只有 platform 版本 cookie 和 guest 状态，不应保存
    expect(onSaved).not.toHaveBeenCalled();
    expect(readAuthState(HOST)).toBeNull();

    // 登录成功：authority 变为 admin，user 有内容
    const loggedIn = {
      cookies: guest.cookies,
      origins: [{ origin: `https://${HOST}`, localStorage: [
        { name: "fga-site", value: JSON.stringify({
          authority: "admin",
          user: { id: 5412, name: "Parker", email: "parker@example.com" },
        }) },
      ] }],
    };
    ctx.set(loggedIn);
    await new Promise((r) => setTimeout(r, 1800));
    expect(onSaved).toHaveBeenCalledTimes(1);
    const saved = readAuthState(HOST)!;
    expect(JSON.parse(saved.origins[0].localStorage[0].value).authority).toBe("admin");

    await stopAuthWatch(sid);
  }, 15000);
});
