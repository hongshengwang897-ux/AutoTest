/**
 * 知识库 / RAG — BM25 稀疏检索纯函数
 *
 * 本地技术栈无向量数据库依赖，检索采用 BM25（对齐 WHartTest 混合检索中的
 * Sparse 通路）。文档分块 → 倒排词频 → BM25 打分 → Top-K。
 * Embedding 稠密检索留有 vector_id 字段，可在配置 embedding 服务后升级。
 */

export interface ChunkDoc {
  id: string;
  content: string;
  chunkIndex: number;
  documentId: string;
  documentTitle?: string;
}

export interface ScoredChunk extends ChunkDoc {
  score: number;
}

/** 中文/英文分词：连续 CJK 字符逐字拆分 + 连续拉丁/数字词元 */
export function tokenize(text: string): string[] {
  const tokens: string[] = [];
  const cjkRuns = text.match(/[\u4e00-\u9fff\u3400-\u4dbf]+/g) || [];
  for (const run of cjkRuns) {
    // CJK 2-gram：兼顾召回与粒度（单字噪声大，3-gram 召回不足）
    for (let i = 0; i < run.length - 1; i += 1) tokens.push(run.slice(i, i + 2));
    if (run.length === 1) tokens.push(run);
  }
  const latin = text.toLowerCase().match(/[a-z0-9_]{2,}/g) || [];
  tokens.push(...latin);
  return tokens;
}

/** BM25 参数（业界常规取值） */
const K1 = 1.5;
const B = 0.75;

/**
 * BM25 检索：对候选分块按查询词打分，返回 Top-K（score 降序）。
 * score <= 0 的分块视为无相关性行丢弃。
 */
export function bm25Search(query: string, chunks: ChunkDoc[], topK = 5): ScoredChunk[] {
  const queryTokens = tokenize(query);
  if (!queryTokens.length || !chunks.length) return [];

  // 倒排：token → 出现该 token 的分块集合
  const docTokens = chunks.map((c) => tokenize(c.content));
  const docLens = docTokens.map((t) => t.length || 1);
  const avgLen = docLens.reduce((a, b) => a + b, 0) / docLens.length;

  const df = new Map<string, number>();
  for (const tokens of docTokens) {
    for (const t of new Set(tokens)) df.set(t, (df.get(t) || 0) + 1);
  }

  const tfMaps = docTokens.map((tokens) => {
    const tf = new Map<string, number>();
    for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1);
    return tf;
  });

  const scored: ScoredChunk[] = chunks.map((chunk, i) => {
    const tf = tfMaps[i];
    let score = 0;
    for (const qt of new Set(queryTokens)) {
      const f = tf.get(qt) || 0;
      if (!f) continue;
      const n = df.get(qt) || 0;
      const idf = Math.log(1 + (chunks.length - n + 0.5) / (n + 0.5));
      score += idf * (f * (K1 + 1)) / (f + K1 * (1 - B + B * (docLens[i] / avgLen)));
    }
    return { ...chunk, score: Number(score.toFixed(4)) };
  });

  return scored
    .filter((c) => c.score > 0)
    .sort((a, b2) => b2.score - a.score)
    .slice(0, topK);
}

/**
 * 文本分块：按目标长度滑动窗口切分，段落边界优先。
 * chunkSize 目标块大小（字符），chunkOverlap 相邻块重叠。
 */
export function chunkText(content: string, chunkSize = 1000, chunkOverlap = 200): Array<{ content: string; startIndex: number; endIndex: number }> {
  const text = String(content || "");
  if (!text.trim()) return [];
  if (text.length <= chunkSize) {
    return [{ content: text, startIndex: 0, endIndex: text.length }];
  }
  const out: Array<{ content: string; startIndex: number; endIndex: number }> = [];
  let start = 0;
  const step = Math.max(chunkSize - chunkOverlap, 1);
  while (start < text.length) {
    let end = Math.min(start + chunkSize, text.length);
    // 段落边界优先：在窗口后半段找最后一个换行
    if (end < text.length) {
      const window = text.slice(start, end);
      const lastBreak = Math.max(window.lastIndexOf("\n"), window.lastIndexOf("。"));
      if (lastBreak > chunkSize * 0.5) end = start + lastBreak + 1;
    }
    const piece = text.slice(start, end);
    if (piece.trim()) out.push({ content: piece, startIndex: start, endIndex: end });
    if (end >= text.length) break;
    start = end > start ? end : start + step;
    // 重叠：回退 overlap（保持语义连续）
    if (chunkOverlap > 0 && start < text.length) {
      start = Math.max(start - chunkOverlap, 0);
      // 防死循环：若回退后没有前进过则强制步进
      if (out.length && start <= out[out.length - 1].startIndex) {
        start = out[out.length - 1].endIndex;
      }
    }
  }
  return out;
}
