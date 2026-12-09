/**
 * SP4 AI — LLM 客户端
 *
 * 面向 OpenAI 兼容的 /chat/completions 接口；apiUrl 已含 /v1 之类前缀，
 * 直接拼接 /chat/completions。非流式即可（stream:false）。
 * 网络错误 / 非 2xx 按 config.maxRetries 重试，用 AbortController 做超时。
 */

import { assertPublicHttpUrl } from "../url-guard.js"; // FIX-P0-SSRF：LLM apiUrl 出站防护

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface LlmClientConfig {
  apiUrl: string;
  apiKey: string;
  model: string;
  maxRetries?: number;
  requestTimeout?: number;
}

export interface ChatCompleteResult {
  content: string;
  tokensUsed: number;
}

const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_TIMEOUT_MS = 60000;

/** system 提示词在最前，随后历史，最后用户消息 */
export function buildChatMessages(
  system: string,
  history: ChatMessage[],
  user: string
): ChatMessage[] {
  const messages: ChatMessage[] = [];
  if (system) messages.push({ role: "system", content: system });
  for (const item of history || []) messages.push({ role: item.role, content: item.content });
  messages.push({ role: "user", content: user });
  return messages;
}

/** 从 SSE 文本中提取 delta.content 序列，遇 data: [DONE] 结束 */
export function extractSseDeltas(text: string): string[] {
  const deltas: string[] = [];
  for (const line of String(text || "").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) continue;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === "[DONE]") continue;
    try {
      const json = JSON.parse(payload) as any;
      const delta = json?.choices?.[0]?.delta?.content;
      if (typeof delta === "string" && delta.length > 0) deltas.push(delta);
    } catch {
      // 忽略无法解析的事件行
    }
  }
  return deltas;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 获取 OpenAI 兼容服务的模型列表（GET {apiUrl}/models）。
 * 返回模型 id 数组；网络错误 / 非 2xx 抛出带状态信息的 Error。
 */
export async function fetchModels(
  config: Pick<LlmClientConfig, "apiUrl" | "apiKey">,
  timeoutMs = 15000
): Promise<string[]> {
  // FIX-P0-SSRF：LLM API 地址为用户输入，出站前做协议/内网/DNS 解析校验
  await assertPublicHttpUrl(config.apiUrl, "LLM API 地址");
  const url = `${config.apiUrl.replace(/\/+$/, "")}/models`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {},
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`获取模型列表失败：HTTP ${response.status}`);
    const data = (await response.json()) as any;
    const list = Array.isArray(data?.data) ? data.data : [];
    const ids: string[] = list
      .map((item: any) => (typeof item?.id === "string" ? item.id : ""))
      .filter((s: any): s is string => typeof s === "string" && s.length > 0);
    return [...new Set(ids)].sort((a, b) => a.localeCompare(b));
  } catch (error: any) {
    if (error?.name === "AbortError") throw new Error(`获取模型列表超时（${timeoutMs}ms）`);
    throw error instanceof Error ? error : new Error(String(error));
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 发起一次非流式对话补全。
 * 网络错误 / 超时 / 429 / 5xx / 408 时重试 maxRetries 次（默认 2），重试间做简单退避；
 * 其余 4xx 为确定性错误，直接抛出。
 */
export async function chatComplete(
  config: LlmClientConfig,
  messages: ChatMessage[]
): Promise<ChatCompleteResult> {
  const maxRetries = typeof config.maxRetries === "number" ? config.maxRetries : DEFAULT_MAX_RETRIES;
  const timeoutMs = typeof config.requestTimeout === "number" && config.requestTimeout > 0
    ? config.requestTimeout
    : DEFAULT_TIMEOUT_MS;
  const url = `${config.apiUrl.replace(/\/+$/, "")}/chat/completions`;
  const body = JSON.stringify({ model: config.model, messages, stream: false });
  // FIX-P0-SSRF：出站前校验 apiUrl（chatComplete）
  await assertPublicHttpUrl(config.apiUrl, "LLM API 地址");

  let lastError: Error = new Error("LLM 请求失败");
  // 确定性 4xx（除 408/429）不应重试：置位后在循环外抛出，避免 throw 被自身 catch 吞掉
  let fatalStatus = false;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.apiKey}`,
        },
        body,
        signal: controller.signal,
      });
      if (!response.ok) {
        lastError = new Error(`LLM 返回 HTTP ${response.status}`);
        // 仅对 429 / 408 / 5xx 重试；其余 4xx 为确定性错误，直接失败
        const retryableStatus = response.status === 429 || response.status === 408 || response.status >= 500;
        if (!retryableStatus) { fatalStatus = true; break; }
      } else {
        const data = (await response.json()) as any;
        const content = data?.choices?.[0]?.message?.content ?? "";
        const tokensUsed = data?.usage?.total_tokens ?? 0;
        return { content: String(content), tokensUsed: Number(tokensUsed) || 0 };
      }
    } catch (error: any) {
      lastError = error?.name === "AbortError"
        ? new Error(`LLM 请求超时（${timeoutMs}ms）`)
        : (error instanceof Error ? error : new Error(String(error)));
    } finally {
      clearTimeout(timer);
    }
    if (attempt < maxRetries && !fatalStatus) await sleep(Math.min(500 * (attempt + 1), 2000));
  }
  throw lastError;
}

export interface ChatStreamCallbacks {
  /** 收到一个增量文本块 */
  onDelta: (delta: string) => void;
}

export interface ChatStreamResult {
  content: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

/**
 * 流式对话补全（SSE）：逐块回调 onDelta，结束时返回聚合内容与 token 用量。
 * 流式不做重试（增量已发出，重试会导致内容重复）；连接失败直接抛错。
 * usage 依赖 stream_options.include_usage（OpenAI 兼容服务普遍支持），拿不到时按字符数估算。
 */
export async function chatCompleteStream(
  config: LlmClientConfig,
  messages: ChatMessage[],
  callbacks: ChatStreamCallbacks
): Promise<ChatStreamResult> {
  const timeoutMs = typeof config.requestTimeout === "number" && config.requestTimeout > 0
    ? config.requestTimeout
    : DEFAULT_TIMEOUT_MS;
  const url = `${config.apiUrl.replace(/\/+$/, "")}/chat/completions`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  // FIX-P0-SSRF：出站前校验 apiUrl（流式 chat）
  await assertPublicHttpUrl(config.apiUrl, "LLM API 地址");
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({ model: config.model, messages, stream: true, stream_options: { include_usage: true } }),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`LLM 返回 HTTP ${response.status}`);
    const body = response.body;
    if (!body) throw new Error("LLM 响应无内容流");

    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let content = "";
    let inputTokens = 0;
    let outputTokens = 0;
    let totalTokens = 0;

    const handleEvent = (payload: string) => {
      if (!payload || payload === "[DONE]") return;
      try {
        const json = JSON.parse(payload) as any;
        const delta = json?.choices?.[0]?.delta?.content;
        if (typeof delta === "string" && delta.length > 0) {
          content += delta;
          callbacks.onDelta(delta);
        }
        const usage = json?.usage;
        if (usage) {
          inputTokens = Number(usage.prompt_tokens) || inputTokens;
          outputTokens = Number(usage.completion_tokens) || outputTokens;
          totalTokens = Number(usage.total_tokens) || totalTokens;
        }
      } catch {
        // 忽略无法解析的事件行
      }
    };

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      // SSE 事件以空行分隔
      let separatorIndex: number;
      while ((separatorIndex = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, separatorIndex).trim();
        buffer = buffer.slice(separatorIndex + 1);
        if (line.startsWith("data:")) handleEvent(line.slice(5).trim());
      }
    }
    // 处理残留在缓冲区的最后一条事件
    const tail = buffer.trim();
    if (tail.startsWith("data:")) handleEvent(tail.slice(5).trim());

    if (!totalTokens) {
      inputTokens = inputTokens || Math.ceil(JSON.stringify(messages).length / 4);
      outputTokens = outputTokens || Math.ceil(content.length / 4);
      totalTokens = inputTokens + outputTokens;
    }
    return { content, inputTokens, outputTokens, totalTokens };
  } catch (error: any) {
    if (error?.name === "AbortError") throw new Error(`LLM 请求超时（${timeoutMs}ms）`);
    throw error instanceof Error ? error : new Error(String(error));
  } finally {
    clearTimeout(timer);
  }
}
