/**
 * SP4 AI — 编排纯函数
 *
 * 只放无副作用的提示词构建 / 模型输出解析 / 修复终止判断函数，
 * 便于单测，不 import 数据库或 Express。
 */

/** 接口用例步骤的 interfaceData 形状（与 api_interfaces / InterfaceData 对齐） */
export interface ApiCaseStepDraft {
  name: string;
  interfaceData: {
    method: string;
    url: string;
    headers: Array<{ key: string; value: string }>;
    params: Array<{ key: string; value: string }>;
    body: unknown;
    extract: Array<{ variable: string; path: string }>;
    variables: Record<string, string>;
    validators: Array<Record<string, unknown>>;
  };
}

/** 构建接口用例生成的中文提示词，要求模型只输出指定 JSON 结构 */
export function buildApiCasePrompt(
  iface: Record<string, any>,
  envs: string[],
  userHint: string
): string {
  const summary = JSON.stringify({
    name: iface?.name ?? "",
    method: iface?.method ?? "",
    url: iface?.url ?? "",
    headers: iface?.headers ?? [],
    params: iface?.params ?? [],
    body: iface?.body ?? {},
  });
  const envList = (envs || []).filter(Boolean);
  const envLine = envList.length
    ? `可用测试环境列表：${envList.join("、")}。`
    : "当前没有可用测试环境。";
  const hintLine = userHint && userHint.trim() ? `\n用户补充要求：${userHint.trim()}` : "";
  return [
    "你是接口自动化测试专家。请根据下面的接口定义生成一条接口测试用例。",
    `接口定义摘要：${summary}`,
    envLine,
    "要求：",
    "1. 步骤中补全合理的请求头、请求参数与请求体，必要时补充变量提取 extract 与断言 validators（至少包含 {\"eq\":[\"status_code\",200]}）。",
    "2. 只输出 JSON，不要输出任何解释文字或 Markdown 代码块标记。",
    "3. 输出结构固定为：",
    '{"name":"用例名称","priority":"P2","steps":[{"name":"步骤名","interfaceData":{"method":"GET","url":"/api/xx","headers":[],"params":[],"body":{},"extract":[],"variables":{},"validators":[{"eq":["status_code",200]}]}}]}',
    hintLine,
  ].join("\n");
}

/** 构建 UI 用例生成的中文提示词，要求模型只输出指定 JSON 结构 */
export function buildUiCasePrompt(
  page: Record<string, any>,
  elements: Array<Record<string, any>>,
  userHint: string
): string {
  const elementLines = (elements || [])
    .map((e, i) => `${i + 1}. name=${e?.name ?? ""}，locatorType=${e?.locatorType ?? ""}，locatorValue=${e?.locatorValue ?? ""}`)
    .join("\n");
  const hintLine = userHint && userHint.trim() ? `\n用户补充要求：${userHint.trim()}` : "";
  return [
    "你是 UI 自动化测试专家。请根据下面的页面与元素列表生成一条 UI 测试用例。",
    `页面：name=${page?.name ?? ""}，url=${page?.url ?? ""}`,
    "可用元素：",
    elementLines || "（无元素）",
    "要求：",
    "1. 每个步骤只能使用上面列出的元素，selector 使用该元素的 locatorValue。",
    "2. 只输出 JSON，不要输出任何解释文字或 Markdown 代码块标记。",
    "3. 输出结构固定为：",
    '{"name":"用例名称","steps":[{"pageStepName":"步骤名","stepType":0,"opeKey":"click","opeValue":{"selector":"#login"}}]}',
    hintLine,
  ].join("\n");
}

/**
 * 解析模型输出中的 JSON：
 * 优先提取 ```json ... ``` 代码块；否则取第一个平衡的 {...} 片段；
 * JSON.parse 失败返回 null。
 */
export function parseModelJson(text: string): any | null {
  if (!text || typeof text !== "string") return null;

  // 1) ```json ... ``` 代码块（兼容无语言标注的 ``` 块）
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) {
    const candidate = fence[1].trim();
    try {
      return JSON.parse(candidate);
    } catch { /* 继续尝试其他策略 */ }
  }

  // 2) 从第一个 { 开始扫描平衡括号片段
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

/** 修复循环是否应停止（attempt 从 1 计） */
export function shouldStopRepair(attempt: number, maxAttempts = 5): boolean {
  return attempt >= maxAttempts;
}
