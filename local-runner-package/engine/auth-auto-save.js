/**
 * 登录态自动保存模块（Local Runner 版本）
 *
 * 对应 api/src/auth-auto-save.ts：每 1.5s 轮询 storageState，变化时自动落盘。
 */
import { createHash } from "node:crypto";
import { hostOf, readAuthState, saveAuthState } from "./auth-state.js";

const watches = new Map();
const POLL_MS = 1500;

/** 仅用真正代表登录态的部分计算指纹，排除元信息 */
function fingerprint(state) {
    const core = {
        cookies: (state.cookies || []).map((c) => [c.name, c.value, c.domain, c.path]),
        origins: (state.origins || []).map((o) => [o.origin, (o.localStorage || []).map((l) => [l.name, l.value])]),
    };
    return createHash("sha256").update(JSON.stringify(core)).digest("hex");
}

/** 判断 storageState 是否包含"已认证"的登录信息，而非访客初始化状态 */
function hasAuthInfo(state) {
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
                if (!/^\d+$/.test(value) || value.length > 4) return true;
            }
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
                }
                catch {
                    // 非 JSON，按普通字符串处理
                }
            }
        }
    }
    return false;
}

async function checkAndSave(sessionId) {
    const watch = watches.get(sessionId);
    if (!watch || watch.busy) return;
    watch.busy = true;
    try {
        // SSO / 重定向跨域跳转时按当前 URL 重算 host，避免把 B 站凭据写进 A 站文件
        const currentHost = hostOf(watch.getUrl());
        if (!currentHost) return;
        if (currentHost !== watch.host) {
            watch.host = currentHost;
            const existing = readAuthState(currentHost);
            watch.lastHash = existing ? fingerprint(existing) : "";
        }
        const state = await watch.context.storageState();
        if (!hasAuthInfo(state)) return;
        const hash = fingerprint(state);
        if (hash === watch.lastHash) return;
        saveAuthState(watch.host, state, watch.getUrl());
        watch.lastHash = hash;
        watch.onSaved?.({ host: watch.host, cookies: state.cookies?.length || 0, origins: state.origins?.length || 0 });
    }
    catch (error) {
        if (process.env.DEBUG_AUTH_SAVE)
            console.warn("[AuthAutoSave] 检测失败:", error instanceof Error ? error.message : error);
    }
    finally {
        watch.busy = false;
    }
}

/** 开始监听一个会话的登录态变化 */
export function startAuthWatch(sessionId, context, getUrl, onSaved) {
    stopAuthWatch(sessionId);
    const host = hostOf(getUrl());
    if (!host) return;
    const existing = readAuthState(host);
    const watch = {
        context,
        getUrl,
        host,
        lastHash: existing ? fingerprint(existing) : "",
        timer: setInterval(() => void checkAndSave(sessionId), POLL_MS),
        busy: false,
        onSaved,
    };
    watch.timer.unref?.();
    watches.set(sessionId, watch);
}

/** 停止监听；若有未落盘的变化则补一次保存（带超时，避免卡住清理流程） */
export async function stopAuthWatch(sessionId) {
    const watch = watches.get(sessionId);
    if (!watch) return null;
    clearInterval(watch.timer);
    watches.delete(sessionId);
    let saved = null;
    try {
        if (!watch.context.isClosed?.()) {
            const state = await Promise.race([
                watch.context.storageState(),
                new Promise((_, reject) => setTimeout(() => reject(new Error("storageState timeout")), 2000)),
            ]);
            const currentHost = hostOf(watch.getUrl()) || watch.host;
            if (hasAuthInfo(state) && fingerprint(state) !== watch.lastHash) {
                saveAuthState(currentHost, state, watch.getUrl());
                saved = { host: currentHost, cookies: state.cookies?.length || 0, origins: state.origins?.length || 0 };
                watch.onSaved?.(saved);
            }
        }
    }
    catch {
        // 关闭过程中取不到状态属正常，忽略
    }
    return saved;
}

/** 立即检查并保存一次 */
export async function flushAuthWatch(sessionId) {
    await checkAndSave(sessionId);
}
