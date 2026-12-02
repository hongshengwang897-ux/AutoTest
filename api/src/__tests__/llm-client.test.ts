import { describe, it, expect, vi, beforeEach } from "vitest";
import { buildChatMessages, extractSseDeltas, chatComplete } from "../ai/llm-client.js";

const config = {
  apiUrl: "https://api.example.com/v1",
  apiKey: "sk-test",
  model: "gpt-4o-mini",
};

function mockFetchOnce(payload: any, init?: { status?: number; ok?: boolean; reject?: Error }) {
  const fn = vi.fn(async (_url: string, _init: RequestInit) => {
    if (init?.reject) throw init.reject;
    const status = init?.status ?? 200;
    return {
      ok: init?.ok ?? (status >= 200 && status < 300),
      status,
      json: async () => payload,
    } as unknown as Response;
  });
  return fn;
}

describe("buildChatMessages", () => {
  it("prepends system message and appends user message", () => {
    const history: Array<{ role: "user" | "assistant"; content: string }> = [
      { role: "user", content: "hi" },
      { role: "assistant", content: "hello" },
    ];
    const out = buildChatMessages("You are helpful", history, "final");
    expect(out).toEqual([
      { role: "system", content: "You are helpful" },
      { role: "user", content: "hi" },
      { role: "assistant", content: "hello" },
      { role: "user", content: "final" },
    ]);
  });
});

describe("extractSseDeltas", () => {
  it("extracts content deltas and stops at [DONE]", () => {
    const text = 'data: {"choices":[{"delta":{"content":"A"}}]}\n\ndata: [DONE]\n\n';
    expect(extractSseDeltas(text)).toEqual(["A"]);
  });
});

describe("chatComplete", () => {
  beforeEach(() => { vi.restoreAllMocks(); });

  it("posts to /chat/completions with Bearer auth and returns content/tokens", async () => {
    const fn = mockFetchOnce({ choices: [{ message: { content: "ok" } }], usage: { total_tokens: 42 } });
    vi.stubGlobal("fetch", fn);
    const res = await chatComplete(config, buildChatMessages("sys", [], "hi"));
    expect(res).toEqual({ content: "ok", tokensUsed: 42 });
    const [url, init] = fn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.example.com/v1/chat/completions");
    expect((init.headers as Record<string, string>)["Authorization"]).toBe("Bearer sk-test");
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe("gpt-4o-mini");
    expect(body.stream).toBe(false);
    expect(body.messages[0]).toEqual({ role: "system", content: "sys" });
  });

  it("defaults tokensUsed to 0 when usage missing", async () => {
    vi.stubGlobal("fetch", mockFetchOnce({ choices: [{ message: { content: "x" } }] }));
    const res = await chatComplete(config, []);
    expect(res.tokensUsed).toBe(0);
  });

  it("retries on network error up to maxRetries", async () => {
    const flaky = vi.fn()
      .mockRejectedValueOnce(new Error("boom"))
      .mockRejectedValueOnce(new Error("boom"))
      .mockImplementationOnce(async () => ({
        ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "ok" } }] }),
      } as unknown as Response));
    vi.stubGlobal("fetch", flaky);
    const res = await chatComplete({ ...config, maxRetries: 2, requestTimeout: 5000 }, []);
    expect(res.content).toBe("ok");
    expect(flaky).toHaveBeenCalledTimes(3);
  });

  it("gives up after maxRetries and throws", async () => {
    const fn = vi.fn(async () => { throw new Error("boom"); });
    vi.stubGlobal("fetch", fn);
    await expect(chatComplete({ ...config, maxRetries: 1, requestTimeout: 5000 }, [])).rejects.toThrow();
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("does not retry deterministic 4xx (except 408/429)", async () => {
    const fn = vi.fn(async () => ({
      ok: false, status: 401, json: async () => ({}),
    } as unknown as Response));
    vi.stubGlobal("fetch", fn);
    await expect(chatComplete({ ...config, maxRetries: 3, requestTimeout: 5000 }, [])).rejects.toThrow("HTTP 401");
    expect(fn).toHaveBeenCalledTimes(1); // 确定性错误立即失败，不重试
  });

  it("retries on 429 and 5xx", async () => {
    const fn = vi.fn()
      .mockImplementationOnce(async () => ({ ok: false, status: 429, json: async () => ({}) } as unknown as Response))
      .mockImplementationOnce(async () => ({ ok: false, status: 503, json: async () => ({}) } as unknown as Response))
      .mockImplementationOnce(async () => ({
        ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "ok" } }], usage: { total_tokens: 1 } }),
      } as unknown as Response));
    vi.stubGlobal("fetch", fn);
    const res = await chatComplete({ ...config, maxRetries: 2, requestTimeout: 5000 }, []);
    expect(res.content).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(3);
  });
});
