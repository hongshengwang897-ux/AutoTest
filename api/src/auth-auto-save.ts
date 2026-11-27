/**
 * 登录态自动保存模块
 *
 * 对活跃的录制会话定期轮询 Playwright storageState，检测到 cookie / localStorage
 * 发生变化（且确实有登录信息）时自动持久化，无需用户手动点保存。
 *
 * 关键设计：
 *  - 只对 cookies + origins.localStorage 做哈希，排除 savedAt/url 等元信息，避免自写入触发循环
 *  - 哈希相同不重复写盘；变化才写
 *  - 会话关闭时停止轮询并 flush 最后一次变化，避免刚登录就关闭导致丢失
 */
import type { BrowserContext } from "playwright";
import { createHash } from "node:crypto";
import { hostOf, readAuthState, saveAuthState, type AuthState } from "./auth-state.js";

interface Watch {
  context: BrowserContext;
  getUrl: () => string;
  host: string;
  lastHash: string;
  timer: ReturnType<typeof setInterval>;
  busy: boolean;
  dirty: boolean;
  lastState: AuthState | null;
  onSaved?: (info: { host: string; cookies: number; origins: number }) => void;
}

const watches = new Map<string, Watch>();
const POLL_MS = 1500;

/** 仅用真正代表登录态的部分计算指纹，排除元信息 */
function fingerprint(state: AuthState): string {
  const core = {
    cookies: (state.cookies || []).map((c) => [c.name, c.value, c.domain, c.path]),
    origins: (state.origins || []).map((o) => [o.origin, (o.localStorage || []).map((l) => [l.name, l.value])]),
  };
  return createHash("sha256").update(JSON.stringify(core)).digest("hex");
}

/**
 * 判断 storageState 是否包含"已认证"的登录信息，而非仅站点初始化的访客状态。
 *
 * 规则（满足任一即视为已登录）：
 *  1. cookie 名含 session/token/auth/login/jwt/sid 等认证标志，且值非空
 *  2. localStorage 中含认证标志的项，且值不是 guest/空对象
 *  3. localStorage 中存在 JSON 对象且带 authority/role/user 等字段、值非 guest
 *
 * 这样避免把 "authority: guest" 之类的访客初始化状态误保存为登录态。
 */
function hasAuthInfo(state: AuthState): boolean {
  const AUTH_KEYS = /session|token|auth|login|jwt|sid|credential|user/i;
  const GUEST_VALUES = /^guest$|^anonymous$|^\{\s*"[^"]*":\s*\{\s*\}.*authority"\s*:\s*"guest"/i;

  for (const c of state.cookies || []) {
    if (AUTH_KEYS.test(c.name) && c.value && !GUEST_VALUES.test(String(c.value))) return true;
  }
  for (const o of state.origins || []) {
    for (const item of o.localStorage || []) {
      const value = String(item.value || "");
      if (!value || value === "{}" || value === "null") continue;
      if (AUTH_KEYS.test(item.name) && !GUEST_VALUES.test(value)) {
        // 名称命中认证标志且值不是访客占位
        if (!/^\d+$/.test(value) || value.length > 4) return true;
      }
      // JSON 对象里带登录用户字段
      if (value.trim().startsWith("{")) {
        try {
          const obj = JSON.parse(value);
          const authority = obj.authority ?? obj.role ?? obj.userRole;
          if (authority && !/^guest$|^anonymous$/i.test(String(authority))) return true;
          if (obj.user && typeof obj.user === "object" && Object.keys(obj.user).length > 0) {
            const user = obj.user;
            if (user.email || user.username || user.name || user.id) return true;
          }
          if (obj.token || obj.accessToken || obj.sessionId) return true;
        } catch {
          // 非 JSON，按普通字符串处理
        }
      }
    }
  }
  return false;
}

async function checkAndSave(sessionId: string): Promise<void> {
  const watch = watches.get(sessionId);
  if (!watch || watch.busy) return;
  watch.busy = true;
  try {
    // 页面可能因 SSO / 重定向跨域名跳转，按当前 URL 重算 host，避免把 B 站的凭据写进 A 站文件
    const currentHost = hostOf(watch.getUrl());
    if (!currentHost) return;
    if (currentHost !== watch.host) {
      watch.host = currentHost;
      // 新 host 的已存状态作为基线，若与当前状态相同则无需写盘
      const existing = readAuthState(currentHost);
      watch.lastHash = existing ? fingerprint(existing) : "";
    }
    const state = await watch.context.storageState() as AuthState;
    if (!hasAuthInfo(state)) return;
    const hash = fingerprint(state);
    if (hash === watch.lastHash) return;

    // 状态变化：保存并记住指纹
    watch.lastState = state;
    watch.dirty = true;
    saveAuthState(watch.host, state, watch.getUrl());
    watch.lastHash = hash;
    watch.dirty = false;
    watch.onSaved?.({
      host: watch.host,
      cookies: state.cookies?.length || 0,
      origins: state.origins?.length || 0,
    });
  } catch (error) {
    // 页面导航中 storageState 可能短暂失败，忽略下一次再试
    if (process.env.DEBUG_AUTH_SAVE) {
      console.warn("[AuthAutoSave] 检测失败:", error instanceof Error ? error.message : error);
    }
  } finally {
    watch.busy = false;
  }
}

/**
 * 开始监听一个会话的登录态变化。
 * 若该 host 已有保存的登录态，以其指纹作为基线，避免访问时注入后立刻重复写盘。
 */
export function startAuthWatch(
  sessionId: string,
  context: BrowserContext,
  getUrl: () => string,
  onSaved?: (info: { host: string; cookies: number; origins: number }) => void,
): void {
  stopAuthWatch(sessionId);
  const host = hostOf(getUrl());
  if (!host) return;
  const existing = readAuthState(host);
  const watch: Watch = {
    context,
    getUrl,
    host,
    lastHash: existing ? fingerprint(existing) : "",
    timer: setInterval(() => void checkAndSave(sessionId), POLL_MS),
    busy: false,
    dirty: false,
    lastState: null,
    onSaved,
  };
  watch.timer.unref?.(); // 不阻止进程退出
  watches.set(sessionId, watch);
}

/** 停止监听；若停止时有未落盘的变化则补一次保存 */
export async function stopAuthWatch(sessionId: string): Promise<{ host: string; cookies: number; origins: number } | null> {
  const watch = watches.get(sessionId);
  if (!watch) return null;
  clearInterval(watch.timer);
  watches.delete(sessionId);
  let saved: { host: string; cookies: number; origins: number } | null = null;
  try {
    if (!watch.context.isClosed?.()) {
      const state = await watch.context.storageState() as AuthState;
      if (hasAuthInfo(state) && fingerprint(state) !== watch.lastHash) {
        saveAuthState(watch.host, state, watch.getUrl());
        saved = {
          host: watch.host,
          cookies: state.cookies?.length || 0,
          origins: state.origins?.length || 0,
        };
        watch.onSaved?.(saved);
      }
    }
  } catch {
    // 关闭过程中取不到状态属正常，忽略
  }
  return saved;
}

/** 立即检查并保存一次（供手动触发或关键节点调用） */
export async function flushAuthWatch(sessionId: string): Promise<void> {
  await checkAndSave(sessionId);
}
