/**
 * Skill 沙箱 — 安全解压、SKILL.md 解析、执行护栏（对齐 WHartTest skills + skill_exec_guard.py）
 *
 * 三层防护本地化：
 * 1. 解压防护：防 Zip Slip / 符号链接 / 超量解压（防 zip bomb）
 * 2. 解析防护：SKILL.md frontmatter（name/description）+ 入口脚本发现
 * 3. 执行护栏：启动器白名单（无 shell）/ env 白名单 / 超时整组回收 / 输出上限
 */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

export class SkillGuardError extends Error {}

// ── 1. 安全解压 ──
const MAX_FILES = 2000;
const MAX_TOTAL_SIZE = 50 * 1024 * 1024;
const MAX_ENTRY_BYTES = 10 * 1024 * 1024; // 单文件解压上限（防 zip bomb 单条目膨胀）

/**
 * 安全解压 ZIP buffer 到 destDir。
 * 拒绝：绝对路径 / .. 穿越 / 盘符 / 符号链接位 / 文件数超限 / 总大小超限。
 * 使用 node:zlib 手工解析 local file header（无需第三方依赖）。
 */
export async function safeExtractZip(zipBuf: Buffer, destDir: string): Promise<string[]> {
  const destAbs = path.resolve(destDir);
  fs.mkdirSync(destAbs, { recursive: true });
  const written: string[] = [];
  let offset = 0;
  let fileCount = 0;
  let totalSize = 0;
  const zlib = await import("node:zlib");

  while (offset + 30 <= zipBuf.length) {
    const sig = zipBuf.readUInt32LE(offset);
    if (sig !== 0x04034b50) break; // local file header signature
    const flags = zipBuf.readUInt16LE(offset + 6);
    const method = zipBuf.readUInt16LE(offset + 8);
    const compressedSize = zipBuf.readUInt32LE(offset + 18);
    const uncompressedSize = zipBuf.readUInt32LE(offset + 22);
    const nameLen = zipBuf.readUInt16LE(offset + 26);
    const extraLen = zipBuf.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const rawName = zipBuf.subarray(nameStart, nameStart + nameLen).toString("utf8");
    const dataStart = nameStart + nameLen + extraLen;
    offset = dataStart + compressedSize;

    const name = rawName.replace(/\\/g, "/");
    if (!name || name.endsWith("/")) continue; // 目录项
    fileCount += 1;
    if (fileCount > MAX_FILES) throw new SkillGuardError("ZIP 包含过多文件");
    // 防穿越
    const posix = name.split("/").filter(Boolean);
    if (!posix.length || posix.some((p) => p === "..")) throw new SkillGuardError("ZIP 包含非法路径");
    if (/^[a-zA-Z]:/.test(name) || name.startsWith("/")) throw new SkillGuardError("ZIP 包含非法路径");
    if ((flags & 0x0800) === 0 && /[\x00-\x1f]/.test(rawName)) throw new SkillGuardError("ZIP 文件名含非法控制字符");

    const targetAbs = path.resolve(destAbs, ...posix);
    if (!targetAbs.startsWith(destAbs + path.sep) && targetAbs !== destAbs) throw new SkillGuardError("ZIP 包含非法路径（Zip Slip）");
    fs.mkdirSync(path.dirname(targetAbs), { recursive: true });

    const data = zipBuf.subarray(dataStart, dataStart + compressedSize);
    let content: Buffer;
    if (method === 0) {
      content = Buffer.from(data);
    } else if (method === 8) {
      // 流式解压加硬上限：恶意 ZIP 可把 header 的 uncompressedSize 写小但实际膨胀数 GB，
      // 若一次性解压再事后校验会在校验前 OOM。maxOutputLength 超限即抛，防 zip bomb。
      try {
        content = zlib.inflateRawSync(data, { maxOutputLength: MAX_ENTRY_BYTES });
      } catch (e: any) {
        if (/output length|too long/i.test(String(e?.message))) throw new SkillGuardError("解压后单文件超出大小限制（疑似 zip bomb）");
        throw e;
      }
    } else {
      throw new SkillGuardError(`不支持的压缩方式（method=${method}）`);
    }
    if (content.length > MAX_ENTRY_BYTES) throw new SkillGuardError("解压后单文件超出大小限制");
    // 用真实解压大小累计（而非 header 声明值），ZIP64/伪造 header 均无法绕过总大小限制
    totalSize += content.length;
    if (totalSize > MAX_TOTAL_SIZE) throw new SkillGuardError("ZIP 解压后总大小超出限制");
    fs.writeFileSync(targetAbs, content);
    written.push(targetAbs);
  }
  // 未解析出任何条目：非法 ZIP 或空包，显式拒绝（避免静默返回空 Skill）
  if (!written.length) throw new SkillGuardError("无法解析 ZIP（文件头无效或为空包）");
  return written;
}

// ── 2. SKILL.md 解析 ──
export interface SkillMeta {
  name: string;
  description: string;
  entryScript: string | null;
}

/** 解析 SKILL.md YAML frontmatter（name/description），并发现首个入口脚本 */
export function parseSkillDir(dirAbs: string): SkillMeta {
  if (!fs.existsSync(dirAbs)) throw new SkillGuardError("Skill 目录不存在");
  const skillMdPath = path.join(dirAbs, "SKILL.md");
  let name = path.basename(dirAbs);
  let description = "";
  if (fs.existsSync(skillMdPath)) {
    const raw = fs.readFileSync(skillMdPath, "utf8");
    const fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (fm) {
      for (const line of fm[1].split(/\r?\n/)) {
        const m = line.match(/^(name|description)\s*:\s*(.+)$/);
        if (m) {
          const val = m[2].trim().replace(/^["']|["']$/g, "");
          if (m[1] === "name") name = val || name;
          if (m[1] === "description") description = val;
        }
      }
    }
  }
  // 发现入口脚本（跳过 __ / node_modules）
  let entryScript: string | null = null;
  const walk = (d: string, depth: number): void => {
    if (entryScript || depth > 4) return;
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      if (entryScript) return;
      if (ent.isDirectory()) {
        if (!["node_modules", "__pycache__", ".git"].includes(ent.name)) walk(path.join(d, ent.name), depth + 1);
        continue;
      }
      if (ent.name.startsWith("__")) continue;
      if (/\.(py|js|mjs|cjs)$/i.test(ent.name)) { entryScript = path.join(d, ent.name); return; }
    }
  };
  walk(dirAbs, 0);
  return { name, description, entryScript };
}

// ── 3. 执行护栏 ──
const ALLOWED_LAUNCHERS = new Set(["python", "python3", "node", "npx"]);
// 解释器内联代码执行参数：等价于任意代码执行，直接拒绝
const INLINE_CODE_FLAGS: Record<string, Set<string>> = {
  python: new Set(["-c", "-", "-i"]),
  python3: new Set(["-c", "-", "-i"]),
  // --require/-r 可预加载任意模块（如 require('child_process')），属护栏旁路，一并拒绝
  node: new Set(["-e", "--eval", "-p", "--print", "-", "-i", "--require", "-r"]),
  npx: new Set(["-c", "--node-options"]),
};
// 运行期装包 = 供应链风险，拒绝
const BLOCKED_NPM_SUBCOMMANDS = new Set(["install", "i", "add", "ci", "link", "publish", "exec", "x", "pack", "update"]);
// FIX-P1-B5：python -m 危险模块——pip/ensurepip 可联网装包执行任意 setup.py，http.server 可把
// 任意目录挂成 HTTP 文件服务（远程任意文件读取），一并拒绝
const BLOCKED_PY_MODULES = new Set(["pip", "pip3", "ensurepip", "easy_install", "http.server", "venv"]);
// FIX-P1-B6：env 覆盖黑名单——NODE_OPTIONS 等价于被禁的 -r/--require 内联注入，
// PATH/LD_PRELOAD 可劫持动态链接与可执行文件解析，均不得由用户覆盖
const BLOCKED_ENV_KEYS = new Set([
  "NODE_OPTIONS", "NODE_PATH", "PYTHONPATH", "PYTHONSTARTUP", "PYTHONHOME",
  "LD_PRELOAD", "DYLD_INSERT_LIBRARIES", "PATH", "HOME", "BASH_ENV", "ENV",
]);
const MAX_COMMAND_LENGTH = 100000;
const MAX_OUTPUT_BYTES = 256 * 1024;
// env 白名单：仅透传执行所需最小集合，剥离平台机密（FIX-P1-B6：移除 NODE_OPTIONS——它是被禁
// 内联注入的等价通道，保留即旁路）
const ENV_ALLOWLIST = ["PATH", "HOME", "TMPDIR", "TEMP", "TMP", "LANG", "LC_ALL", "PYTHONIOENCODING", "PYTHONUNBUFFERED"];

export interface ParsedCommand {
  argv: string[];
  envOverrides: Record<string, string>;
}

/** 解析命令为 argv（不落盘即可执行）：NAME=VALUE 前缀 → env，其余 → argv；支持单双引号 */
export function parseSkillCommand(command: string): ParsedCommand {
  const cmd = String(command || "").trim();
  if (!cmd) throw new SkillGuardError("命令为空");
  if (cmd.length > MAX_COMMAND_LENGTH) throw new SkillGuardError("命令长度超限");
  if (/[;&|`$<>]/.test(cmd.replace(/"[^"]*"|'[^']*'/g, ""))) {
    throw new SkillGuardError("命令含 shell 元字符（; & | ` $ < >），平台不经 shell 解释命令");
  }
  const tokens: string[] = [];
  const envOverrides: Record<string, string> = {};
  let cur = ""; let quote: string | null = null; let started = false;
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (quote) {
      if (c === quote) { quote = null; tokens.push(cur); cur = ""; started = false; }
      else cur += c;
      continue;
    }
    if (c === '"' || c === "'") { quote = c; started = true; continue; }
    if (c === " " || c === "\t") {
      if (started || cur) { tokens.push(cur); cur = ""; started = false; }
      continue;
    }
    cur += c; started = true;
  }
  if (cur || started) tokens.push(cur);
  if (quote) throw new SkillGuardError("引号未闭合");

  // 前置 NAME=VALUE 视为环境变量
  let idx = 0;
  while (idx < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[idx])) {
    const eq = tokens[idx].indexOf("=");
    const key = tokens[idx].slice(0, eq);
    // FIX-P1-B6：危险环境变量一律拒绝（NODE_OPTIONS 等价内联注入、PATH/LD_PRELOAD 可劫持执行）
    if (BLOCKED_ENV_KEYS.has(key)) {
      throw new SkillGuardError(`禁止覆盖环境变量 ${key}（可被用于绕过护栏或劫持执行）`);
    }
    envOverrides[key] = tokens[idx].slice(eq + 1);
    idx++;
  }
  return { argv: tokens.slice(idx), envOverrides };
}

/** 校验启动器白名单 + 拒绝内联代码执行 + 拒绝运行期装包 */
export function validateSkillCommand(argv: string[]): void {
  if (!argv.length) throw new SkillGuardError("命令缺少启动器");
  const launcher = path.basename(argv[0]).toLowerCase();
  if (!ALLOWED_LAUNCHERS.has(launcher)) {
    throw new SkillGuardError(`启动器「${argv[0]}」不在白名单内（允许：${[...ALLOWED_LAUNCHERS].join(", ")}）`);
  }
  const rest = argv.slice(1);
  const inline = INLINE_CODE_FLAGS[launcher];
  if (inline && rest.some((a) => inline.has(a))) throw new SkillGuardError("拒绝内联代码执行（-c/-e 等任意代码入口）");
  if (launcher === "npx") {
    // FIX-P1-B5：npx 任意包都会联网下载并执行，等价于运行期装包，整体拒绝
    throw new SkillGuardError("拒绝 npx（会联网下载并执行任意包，属供应链风险）；请将依赖打包进 Skill ZIP 后本地引用");
  }
  if ((launcher === "python" || launcher === "python3") && rest[0] === "-m") {
    // FIX-P1-B5：python -m pip/http.server 等危险模块
    const mod = String(rest[1] || "");
    if (BLOCKED_PY_MODULES.has(mod)) {
      throw new SkillGuardError(`拒绝 python -m ${mod}（可联网装包或对外暴露文件服务，属高危操作）`);
    }
  }
}

export interface SkillExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  duration: number;
  timedOut: boolean;
}

/** 执行 Skill 命令：无 shell + 独立进程组 + 超时整组回收 + env 白名单 + 输出上限 */
export function runSkillCommand(argv: string[], opts: { cwd: string; envOverrides?: Record<string, string>; timeoutMs?: number }): Promise<SkillExecResult> {
  validateSkillCommand(argv);
  const launcher = path.basename(argv[0]).toLowerCase();
  const env: Record<string, string> = {};
  for (const k of ENV_ALLOWLIST) if (process.env[k] !== undefined) env[k] = String(process.env[k]);
  // FIX-P1-B6：二次过滤 env 覆盖（纵深防御，parseSkillCommand 已拒绝，这里兜底）
  for (const [k, v] of Object.entries(opts.envOverrides || {})) {
    if (!BLOCKED_ENV_KEYS.has(k)) env[k] = v;
  }

  const startedAt = Date.now();
  const timeoutMs = opts.timeoutMs || 120000;
  return new Promise((resolve) => {
    let stdout = ""; let stderr = ""; let timedOut = false;
    let child: ReturnType<typeof spawn>;
    try {
      // 无 shell：launcher 解析为可执行文件，其余作为 argv 传入
      child = spawn(argv[0], argv.slice(1), { cwd: opts.cwd, env, shell: false, detached: process.platform !== "win32", windowsHide: true });
    } catch (err: any) {
      resolve({ exitCode: -1, stdout: "", stderr: String(err?.message || err), duration: 0, timedOut: false });
      return;
    }
    const cap = (s: string, cur: string): string => (cur.length + s.length > MAX_OUTPUT_BYTES ? cur + s.slice(0, MAX_OUTPUT_BYTES - cur.length) : cur + s);
    child.stdout?.on("data", (d) => { stdout = cap(d.toString(), stdout); });
    child.stderr?.on("data", (d) => { stderr = cap(d.toString(), stderr); });

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (process.platform !== "win32") process.kill(-child.pid!, "SIGKILL");
        else child.kill("SIGKILL");
      } catch { child.kill("SIGKILL"); }
    }, timeoutMs);

    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ exitCode: -1, stdout, stderr: stderr + String(err?.message || err), duration: Date.now() - startedAt, timedOut });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ exitCode: code ?? -1, stdout, stderr, duration: Date.now() - startedAt, timedOut });
    });
  });
}
