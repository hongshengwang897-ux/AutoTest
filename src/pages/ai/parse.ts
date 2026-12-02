/**
 * SP4 AI — 前端 JSON 提取工具
 *
 * 与后端 routes/ai-orchestrator.ts 的 parseModelJson 行为一致：
 * 优先提取 ```json ... ``` 代码块；否则取第一个平衡的 {...} 片段；
 * 解析失败返回 null。
 */
export function extractJsonBlock(text: string): any | null {
  if (!text || typeof text !== "string") return null;

  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) {
    const candidate = fence[1].trim();
    try {
      return JSON.parse(candidate);
    } catch { /* 继续尝试平衡括号 */ }
  }

  const start = text.indexOf("{");
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        const candidate = text.slice(start, i + 1);
        try {
          return JSON.parse(candidate);
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

export default extractJsonBlock;
