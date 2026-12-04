/**
 * BM25 检索纯函数测试 — 分词 / 分块 / 打分排序
 */
import { describe, it, expect } from "vitest";
import { tokenize, chunkText, bm25Search, type ChunkDoc } from "../autotest/bm25.js";

describe("tokenize 中文分词", () => {
  it("CJK 拆 2-gram，拉丁按词元", () => {
    const tokens = tokenize("用户登录 UserLogin 123");
    expect(tokens).toContain("用户");
    expect(tokens).toContain("户登");
    expect(tokens).toContain("登录");
    expect(tokens).toContain("userlogin");
    expect(tokens).toContain("123");
  });

  it("单字 CJK 保留单字", () => {
    expect(tokenize("好")).toContain("好");
  });
});

describe("chunkText 文本分块", () => {
  it("短文本单块", () => {
    const chunks = chunkText("短内容", 1000, 200);
    expect(chunks).toHaveLength(1);
    expect(chunks[0].content).toBe("短内容");
  });

  it("长文本多块且首尾覆盖", () => {
    const long = Array.from({ length: 50 }, (_, i) => `第${i}段。`).join("\n");
    const chunks = chunkText(long, 200, 40);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0].startIndex).toBe(0);
    // 末块应接近文本末尾
    const last = chunks[chunks.length - 1];
    expect(last.endIndex).toBeGreaterThan(long.length - 300);
  });

  it("空文本返回空", () => {
    expect(chunkText("   ")).toEqual([]);
  });
});

describe("bm25Search 检索排序", () => {
  const chunks: ChunkDoc[] = [
    { id: "1", content: "用户登录时需要校验用户名和密码", chunkIndex: 0, documentId: "d1", documentTitle: "登录" },
    { id: "2", content: "设备管理支持增删改查设备信息", chunkIndex: 0, documentId: "d2", documentTitle: "设备" },
    { id: "3", content: "登录失败后需要锁定账号并记录日志", chunkIndex: 1, documentId: "d1", documentTitle: "登录" },
  ];

  it("相关分块排在前面", () => {
    const results = bm25Search("登录 密码", chunks, 5);
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].id).toBe("1");
  });

  it("多词查询覆盖多块并按相关度降序", () => {
    const results = bm25Search("登录", chunks, 5);
    const ids = results.map((r) => r.id);
    expect(ids).toContain("1");
    expect(ids).toContain("3");
    expect(results[0].score).toBeGreaterThanOrEqual(results[results.length - 1].score);
  });

  it("无关查询返回空", () => {
    const results = bm25Search("不存在的词汇xyz", chunks, 5);
    expect(results).toEqual([]);
  });

  it("topK 截断", () => {
    const results = bm25Search("登录", chunks, 1);
    expect(results.length).toBe(1);
  });

  it("空查询返回空", () => {
    expect(bm25Search("", chunks)).toEqual([]);
  });
});
