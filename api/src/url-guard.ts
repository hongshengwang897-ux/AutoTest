import { lookup } from "node:dns/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * 共享 SSRF 防护（FIX-P0-SSRF：统一防护中间件）。
 * 原 browser.ts 内的私有地址校验抽出至此，供录制/自动识别、LLM 客户端、
 * MCP 客户端、性能压测、告警 webhook、知识库抓取等所有服务端出站请求复用。
 */

/** 判断 IPv4（支持点分十进制及十六进制/八进制段、纯十进制整型写法）是否为私有/保留地址 */
export function isPrivateIPv4(host: string): boolean {
  const parts = host.split(".");
  const nums: number[] = [];
  if (parts.length === 4) {
    for (const part of parts) {
      let v: number;
      if (/^0x[0-9a-f]+$/i.test(part)) v = parseInt(part, 16); // 十六进制段，如 0x7f
      else if (/^0\d+$/.test(part)) v = parseInt(part, 8); // 八进制段，如 017
      else if (/^\d+$/.test(part)) v = parseInt(part, 10);
      else return false;
      if (!Number.isInteger(v) || v < 0 || v > 255) return false;
      nums.push(v);
    }
  } else if (parts.length === 1 && (/^0x[0-9a-f]+$/i.test(host) || /^\d+$/.test(host))) {
    // 整型写法，如 2130706433、0x7f000001（均代表 127.0.0.1）
    const v = Number(host);
    if (!Number.isInteger(v) || v < 0 || v > 0xffffffff) return false;
    nums.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  } else {
    return false;
  }
  const [a, b] = nums;
  if (a === 0 || a === 10 || a === 127) return true; // 0.0.0.0/8 未指定、10/8 私有、127/8 环回
  if (a === 169 && b === 254) return true; // 169.254/16 链路本地（含云元数据地址）
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16/12 私有
  if (a === 192 && b === 168) return true; // 192.168/16 私有
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64/10 CGNAT
  if (a >= 224) return true; // 224/4 组播 + 240/4 保留
  return false;
}

/** 判断 IPv6（不含方括号、已去掉 zone index）是否为私有/内网地址 */
export function isPrivateIPv6(host: string): boolean {
  const h = host.toLowerCase();
  if (h === "::" || h === "::1") return true; // 未指定地址 / 环回
  // IPv4 映射地址 ::ffff:x.y.z.w 或 ::ffff:xxxx:xxxx → 按对应 IPv4 判断
  const mapped = h.match(/^::ffff:(.+)$/);
  if (mapped) {
    const tail = mapped[1];
    if (tail.includes(".")) return isPrivateIPv4(tail);
    const groups = tail.split(":");
    if (groups.length === 2) {
      const hi = parseInt(groups[0], 16);
      const lo = parseInt(groups[1], 16);
      if (Number.isInteger(hi) && Number.isInteger(lo)) {
        return isPrivateIPv4(`${(hi >>> 8) & 255}.${hi & 255}.${(lo >>> 8) & 255}.${lo & 255}`);
      }
    }
    return true; // 无法识别的映射形式一律视为内网
  }
  // 取 "::" 压缩前的第一组，判断本地段（WHATWG URL 会将 IPv6 序列化为压缩形式）
  const firstGroup = h.split("::")[0].split(":")[0];
  const g0 = parseInt(firstGroup, 16);
  if (!Number.isInteger(g0)) return false;
  if (g0 >= 0xfc00 && g0 <= 0xfdff) return true; // fc00::/7 唯一本地地址（ULA）
  if (g0 >= 0xfe80 && g0 <= 0xfeff) return true; // fe80::/10 链路本地 + fec0::/10 已废弃站点本地
  return false;
}

/**
 * 是否放行内网/私有地址：
 *  - 环境变量 AUTOTEST_ALLOW_PRIVATE_TARGETS=1，或
 *  - api 目录下存在 allow-private-targets 标记文件
 * 本地部署的录制工具需访问内网被测系统，默认通过标记文件开启。
 */
export function privateTargetsAllowed(): boolean {
  if (process.env.AUTOTEST_ALLOW_PRIVATE_TARGETS === "1") return true;
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    return existsSync(join(here, "..", "allow-private-targets")) ||
           existsSync(join(here, "allow-private-targets"));
  } catch {
    return false;
  }
}

/** 解析 URL 并返回「已去除方括号/zone index 的主机名 + 是否 IPv6 字面量」 */
function parseHost(url: string): { hostname: string; isV6: boolean } | null {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    return null;
  }
  const host = parsedUrl.hostname.toLowerCase();
  let hostname = host;
  const isV6 = hostname.startsWith("[") && hostname.endsWith("]");
  if (isV6) hostname = hostname.slice(1, -1);
  const zoneIndex = hostname.indexOf("%");
  if (zoneIndex >= 0) hostname = hostname.slice(0, zoneIndex); // 去掉 zone index（如 fe80::1%eth0）
  return { hostname, isV6 };
}

/**
 * 校验目标 URL（同步版，仅 IP 字面量检查）。
 * 返回 null 表示通过；返回字符串为拒绝原因（可直接作为错误消息）。
 * 校验：URL 格式 → 协议白名单（http/https）→ 内网放行开关 → IP 字面量私有段。
 * 注意：不做 DNS 解析检查；需要域名解析级防护的出站请求请用 assertPublicHttpUrl（async）。
 */
export function isPrivateTarget(url: string): string | null {
  const parsed = parseHost(url);
  if (!parsed) return "URL 格式无效，请输入完整的网址";
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    return "URL 格式无效，请输入完整的网址";
  }
  // 协议白名单始终生效：内网放行只跳过私有地址检查，不放开 file:// / data: 等危险协议
  if (!["http:", "https:"].includes(parsedUrl.protocol)) {
    return "仅支持 HTTP 或 HTTPS URL";
  }
  // 本地部署的录制/识别工具常需访问内网被测系统（如 172.16.x.x），
  // 显式开启后仅放行私有地址；默认仍保留 SSRF 防护。
  if (privateTargetsAllowed()) return null;
  const { hostname, isV6 } = parsed;
  const privateHost = isV6 || hostname.includes(":")
    ? isPrivateIPv6(hostname)
    : hostname === "localhost" || hostname.endsWith(".localhost") || isPrivateIPv4(hostname);
  if (privateHost) {
    return `目标地址为私有/内网地址，出于安全考虑已拒绝: ${hostname}`;
  }
  return null;
}

/**
 * assert 风格包装（async）：同步检查 + DNS 解析级防护（FIX-P0-SSRF：防域名解析到内网/DNS 重绑定）。
 * 不通过时抛出带中文原因的 Error（供 LLM/MCP/压测/告警/知识库等出站请求调用前使用）。
 * @param label 场景说明，用于错误消息前缀（如 "LLM API 地址"、"压测目标"）
 */
export async function assertPublicHttpUrl(url: string, label = "目标地址"): Promise<void> {
  const syncReason = isPrivateTarget(url);
  if (syncReason) {
    throw new Error(`${label}校验未通过：${syncReason}`);
  }
  const parsed = parseHost(url);
  if (!parsed) return;
  const { hostname, isV6 } = parsed;
  // 域名（非 IP 字面量）才需要 DNS 解析检查
  if (isV6 || hostname.includes(":") || /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || /^[0-9a-fx]+$/i.test(hostname)) {
    return;
  }
  try {
    const records = await lookup(hostname, { all: true, verbatim: true });
    for (const rec of records) {
      const addr = rec.address;
      const privateAddr = addr.includes(":")
        ? isPrivateIPv6(addr.replace(/%\w+$/, ""))
        : isPrivateIPv4(addr);
      if (privateAddr) {
        throw new Error(`${label}校验未通过：域名 ${hostname} 解析到内网地址 ${addr}，出于安全考虑已拒绝`);
      }
    }
  } catch (err: any) {
    if (err instanceof Error && err.message.includes("校验未通过")) throw err;
    if (err?.code !== "ENOTFOUND" && err?.code !== "EAI_AGAIN") {
      // 解析出错（非"不存在"）按拒绝处理，避免绕过
      throw new Error(`${label}校验未通过：域名解析失败（${err?.code || err?.message || "unknown"}），已拒绝`);
    }
    // ENOTFOUND/EAI_AGAIN：域名暂不可解析，交由实际 fetch 报错
  }
}
