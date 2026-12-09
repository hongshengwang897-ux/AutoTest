/**
 * MCP 远程客户端 — streamable-http 传输（对齐 WHartTest mcp_tools/persistent_client.py）
 *
 * JSON-RPC 2.0 over HTTP：initialize → notifications/initialized → tools/list / tools/call。
 * 响应可为单条 JSON 对象或 SSE 数据流（event: message / data:），两种都解析。
 */

import { assertPublicHttpUrl } from "../url-guard.js"; // FIX-P0-SSRF：MCP url 出站防护

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpCallResult {
  content: Array<{ type: string; text?: string; [k: string]: unknown }>;
  isError?: boolean;
  structuredContent?: unknown;
}

export class McpError extends Error {
  constructor(message: string, public readonly code?: number | string) {
    super(message);
  }
}

interface McpClientOptions {
  url: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

/** 从 HTTP 响应体中解析 JSON-RPC result（支持 SSE 数据流与纯 JSON） */
function extractResult(body: string, id: number): any {
  const contentTypeText = body.trim();
  if (!contentTypeText) throw new McpError("MCP 响应为空");

  // SSE 流：逐条找 data: 行，解析出 id 匹配的响应
  if (contentTypeText.startsWith("event:") || contentTypeText.includes("\ndata:") || contentTypeText.startsWith("data:")) {
    for (const line of contentTypeText.split(/\r?\n/)) {
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const msg = JSON.parse(payload);
        if (msg.id === id) {
          if (msg.error) throw new McpError(String(msg.error.message || msg.error), msg.error.code);
          return msg.result;
        }
      } catch (e) {
        if (e instanceof McpError) throw e;
        // 单条 data 解析失败：跳过继续
      }
    }
    throw new McpError("MCP SSE 流中未找到匹配响应");
  }

  // 纯 JSON（服务器返回非 JSON 如 HTML 错误页时，转成友好 McpError 而非裸 SyntaxError）
  let msg: any;
  try {
    msg = JSON.parse(contentTypeText);
  } catch {
    throw new McpError(`MCP 返回非 JSON 响应：${contentTypeText.slice(0, 200)}`);
  }
  if (msg.error) throw new McpError(String(msg.error.message || msg.error), msg.error.code);
  return msg.result;
}

export class McpClient {
  private idCounter = 1;
  private sessionId: string | null = null;

  constructor(private readonly opts: McpClientOptions) {}

  private async rpc(method: string, params?: Record<string, unknown>): Promise<any> {
    const id = this.idCounter++;
    const body: Record<string, unknown> = { jsonrpc: "2.0", id, method };
    if (params !== undefined) body.params = params;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(this.opts.headers || {}),
    };
    if (this.sessionId) headers["Mcp-Session-Id"] = this.sessionId;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.opts.timeoutMs || 30000);
    let resp: Response;
    try {
      // FIX-P0-SSRF：MCP 服务器 URL 为用户输入，出站前做协议/内网/DNS 解析校验
      await assertPublicHttpUrl(this.opts.url, "MCP 服务器地址");
      resp = await fetch(this.opts.url, { method: "POST", headers, body: JSON.stringify(body), signal: controller.signal });
    } catch (err: any) {
      throw new McpError(err?.name === "AbortError" ? "MCP 请求超时" : `MCP 请求失败：${err?.message || err}`);
    } finally {
      clearTimeout(timer);
    }
    if (!resp.ok) {
      const text = await resp.text().catch(() => "");
      throw new McpError(`MCP 返回 HTTP ${resp.status}${text ? `：${text.slice(0, 200)}` : ""}`);
    }
    const sid = resp.headers.get("mcp-session-id") || resp.headers.get("Mcp-Session-Id");
    if (sid) this.sessionId = sid;

    const text = await resp.text();
    if (method === "notifications/initialized") return undefined;
    return extractResult(text, id);
  }

  /** 初始化连接并完成 notifications/initialized 握手 */
  async initialize(): Promise<Record<string, any>> {
    const result = await this.rpc("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: { tools: {} },
      clientInfo: { name: "AutoTest-MCP", version: "1.0.0" },
    });
    // 通知（部分服务要求先 initialize 再发）
    try { await this.rpc("notifications/initialized"); } catch { /* 某些服务不响应通知，忽略 */ }
    return result || {};
  }

  async listTools(): Promise<McpTool[]> {
    const result = await this.rpc("tools/list", {});
    const tools: any[] = Array.isArray(result?.tools) ? result.tools : [];
    return tools.map((t) => ({
      name: String(t.name || ""),
      description: String(t.description || ""),
      inputSchema: t.inputSchema && typeof t.inputSchema === "object" ? t.inputSchema : {},
    }));
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpCallResult> {
    const result = await this.rpc("tools/call", { name, arguments: args || {} });
    return {
      content: Array.isArray(result?.content) ? result.content : [],
      isError: !!result?.isError,
      structuredContent: result?.structuredContent,
    };
  }
}

/** 工具的 HITL 有效配置：工具级优先（-1 表示继承），否则看服务器级 require_hitl + hitl_tools 白名单 */
export function effectiveRequireHitl(toolRequireHitl: number, serverRequireHitl: boolean, serverHitlTools: string[], toolName: string): boolean {
  if (toolRequireHitl !== -1) return toolRequireHitl === 1;
  if (!serverRequireHitl) return false;
  if (!serverHitlTools.length) return true; // 空列表表示所有工具
  return serverHitlTools.includes(toolName);
}
