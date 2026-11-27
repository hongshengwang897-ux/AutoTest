/**
 * 登录态（Playwright storageState）持久化模块
 *
 * 录制时在浏览阶段保存一次登录态，之后：
 *  - 录制访问同一站点时自动注入
 *  - 用例执行时自动加载
 *  - 生成的脚本内联注入，独立运行免登录
 *
 * 存储：api/data/auth-states/<hostname>.json，文件内为 Playwright storageState 对象
 * 域名按 hostname 精确匹配；localhost/127.0.0.1 视为同一主机。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync, readdirSync, statSync, renameSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { BrowserContext } from "playwright";

/** Playwright storageState 的结构（仅用得到的字段，保持宽松） */
export interface AuthState {
  cookies: any[];
  origins: { origin: string; localStorage: { name: string; value: string }[] }[];
  savedAt?: string;
  url?: string;
  [key: string]: any;
}

const STATE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..", "data", "auth-states");

/** 取 URL 的 hostname，作为登录态索引键 */
export function hostOf(url: string): string | null {
  try {
    const host = new URL(url).hostname.toLowerCase();
    // localhost 与 127.0.0.1 是同一台本机，统一键名便于复用
    if (host === "127.0.0.1" || host === "0.0.0.0") return "localhost";
    return host;
  } catch {
    return null;
  }
}

function safeKey(host: string): string {
  // hostname 只含字母数字/点/中括号，替换掉其余字符避免路径穿越
  return host.replace(/[^a-z0-9.\-[\]:]/gi, "_");
}

function statePath(host: string): string {
  return join(STATE_DIR, `${safeKey(host)}.json`);
}

function ensureDir(): void {
  if (!existsSync(STATE_DIR)) mkdirSync(STATE_DIR, { recursive: true });
}

/** 读取指定 host 的登录态；不存在返回 null */
export function readAuthState(host: string): AuthState | null {
  const file = statePath(host);
  if (!existsSync(file)) return null;
  try {
    const state = JSON.parse(readFileSync(file, "utf-8")) as AuthState;
    if (!Array.isArray(state.cookies) || !Array.isArray(state.origins)) return null;
    return state;
  } catch {
    return null;
  }
}

/** 保存登录态；返回保存的 host */
export function saveAuthState(host: string, state: AuthState, url?: string): string {
  ensureDir();
  const normalized: AuthState = {
    cookies: state.cookies || [],
    origins: state.origins || [],
    savedAt: new Date().toISOString(),
    url: url || state.url,
  };
  const file = statePath(host);
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(normalized, null, 2), "utf-8");
  // 原子替换，避免读取方撞上写入过程中的截断文件
  renameSync(temp, file);
  return host;
}

/** 删除指定 host 的登录态；返回是否删除成功 */
export function deleteAuthState(host: string): boolean {
  const file = statePath(host);
  if (!existsSync(file)) return false;
  unlinkSync(file);
  return true;
}

/** 列出全部已保存的登录态（仅元信息，不含 cookie 值） */
export function listAuthStates(): { host: string; savedAt?: string; url?: string; cookies: number; origins: number }[] {
  ensureDir();
  const result: { host: string; savedAt?: string; url?: string; cookies: number; origins: number }[] = [];
  for (const file of readdirSync(STATE_DIR)) {
    if (!file.endsWith(".json")) continue;
    try {
      const full = join(STATE_DIR, file);
      if (!statSync(full).isFile()) continue;
      const state = JSON.parse(readFileSync(full, "utf-8")) as AuthState;
      result.push({
        host: file.slice(0, -5),
        savedAt: state.savedAt,
        url: state.url,
        cookies: Array.isArray(state.cookies) ? state.cookies.length : 0,
        origins: Array.isArray(state.origins) ? state.origins.length : 0,
      });
    } catch {
      // 忽略损坏的文件
    }
  }
  return result.sort((a, b) => (b.savedAt || "").localeCompare(a.savedAt || ""));
}

/** 从 BrowserContext 导出当前登录态 */
export async function exportContextState(context: BrowserContext): Promise<AuthState> {
  return (await context.storageState()) as AuthState;
}

/** 查找与 URL 匹配的登录态（精确 host 优先，其次尝试去掉 www. 的主域） */
export function findAuthStateForUrl(url: string): AuthState | null {
  const host = hostOf(url);
  if (!host) return null;
  const direct = readAuthState(host);
  if (direct) return direct;
  if (host.startsWith("www.")) {
    const apex = readAuthState(host.slice(4));
    if (apex) return apex;
  }
  const www = readAuthState(`www.${host}`);
  if (www) return www;
  return null;
}
