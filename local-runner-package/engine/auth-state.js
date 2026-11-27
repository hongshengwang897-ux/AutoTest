/**
 * 登录态（Playwright storageState）持久化模块（Local Runner 版本）
 *
 * 与 api/src/auth-state.ts 共享同一份存储；默认位于 ../api/data/auth-states/，
 * 可通过 AUTOTEST_AUTH_STATE_DIR 覆盖（分发包中状态文件不在同级目录时使用）。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync, readdirSync, statSync, renameSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const STATE_DIR = process.env.AUTOTEST_AUTH_STATE_DIR
    ? resolve(process.env.AUTOTEST_AUTH_STATE_DIR)
    : resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "api", "data", "auth-states");

/** 取 URL 的 hostname，作为登录态索引键 */
export function hostOf(url) {
    try {
        const host = new URL(url).hostname.toLowerCase();
        // localhost 与 127.0.0.1 是同一台本机，统一键名便于复用
        if (host === "127.0.0.1" || host === "0.0.0.0")
            return "localhost";
        return host;
    }
    catch {
        return null;
    }
}

function safeKey(host) {
    // hostname 只含字母数字/点/中括号，替换掉其余字符避免路径穿越
    return host.replace(/[^a-z0-9.\-[\]:]/gi, "_");
}

function statePath(host) {
    return join(STATE_DIR, `${safeKey(host)}.json`);
}

function ensureDir() {
    if (!existsSync(STATE_DIR))
        mkdirSync(STATE_DIR, { recursive: true });
}

/** 读取指定 host 的登录态；不存在返回 null */
export function readAuthState(host) {
    if (!host) return null;
    const file = statePath(host);
    if (!existsSync(file)) return null;
    try {
        const state = JSON.parse(readFileSync(file, "utf-8"));
        if (!Array.isArray(state.cookies) || !Array.isArray(state.origins)) return null;
        return state;
    }
    catch {
        return null;
    }
}

/** 保存登录态；先写临时文件再原子重命名，避免并发读取撞上截断 */
export function saveAuthState(host, state, url) {
    ensureDir();
    const normalized = {
        cookies: state.cookies || [],
        origins: state.origins || [],
        savedAt: new Date().toISOString(),
        url: url || state.url,
    };
    const file = statePath(host);
    const temp = `${file}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify(normalized, null, 2), "utf-8");
    renameSync(temp, file);
    return host;
}

/** 删除指定 host 的登录态 */
export function deleteAuthState(host) {
    const file = statePath(host);
    if (!existsSync(file)) return false;
    unlinkSync(file);
    return true;
}

/** 列出全部已保存的登录态（仅元信息，不含 cookie 值） */
export function listAuthStates() {
    ensureDir();
    const result = [];
    for (const file of readdirSync(STATE_DIR)) {
        if (!file.endsWith(".json")) continue;
        try {
            const full = join(STATE_DIR, file);
            if (!statSync(full).isFile()) continue;
            const state = JSON.parse(readFileSync(full, "utf-8"));
            result.push({
                host: file.slice(0, -5),
                savedAt: state.savedAt,
                url: state.url,
                cookies: Array.isArray(state.cookies) ? state.cookies.length : 0,
                origins: Array.isArray(state.origins) ? state.origins.length : 0,
            });
        }
        catch {
            // 忽略损坏的文件
        }
    }
    return result.sort((a, b) => (b.savedAt || "").localeCompare(a.savedAt || ""));
}

/** 从 BrowserContext 导出当前登录态 */
export async function exportContextState(context) {
    return (await context.storageState());
}

/** 查找与 URL 匹配的登录态（精确 host 优先，其次 www 与 apex 互查） */
export function findAuthStateForUrl(url) {
    const host = hostOf(url);
    if (!host) return null;
    const direct = readAuthState(host);
    if (direct) return direct;
    if (host.startsWith("www.")) {
        const apex = readAuthState(host.slice(4));
        if (apex) return apex;
    }
    return readAuthState(`www.${host}`);
}
