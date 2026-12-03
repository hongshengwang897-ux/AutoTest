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

/** 功能测试用例的步骤草稿（与 testcase_steps 对齐） */
export interface FunctionalCaseStepDraft {
  description: string;
  expectedResult: string;
}

/** 功能测试用例草稿（与 testcases / testcase_steps 对齐） */
export interface FunctionalCaseDraft {
  name: string;
  precondition: string;
  level: string;
  testType: string;
  notes: string;
  steps: FunctionalCaseStepDraft[];
}

/** 可选的生成约束（测试类型 / 等级 / 数量） */
export interface FunctionalCaseOptions {
  testType?: string;
  level?: string;
  count?: number;
}

/**
 * 构建功能测试用例生成的中文提示词，要求模型只输出指定 JSON 结构。
 *
 * 与 buildApiCasePrompt / buildUiCasePrompt 的差异：这里面向"人写给测试人员看的"
 * 功能用例（描述 + 预期结果），而非可执行的自动化脚本。
 */
export function buildFunctionalCasePrompt(
  requirement: string,
  options: FunctionalCaseOptions = {},
  userHint = ""
): string {
  const testType = options.testType || "functional";
  const level = options.level || "P2";
  const count = Math.max(1, Math.min(Number(options.count) || 1, 20));
  const hintLine = userHint && userHint.trim() ? `\n用户补充要求：${userHint.trim()}` : "";
  return [
    "你是资深测试工程师。请根据下面的需求描述设计功能测试用例。",
    `需求描述：${(requirement || "").trim() || "（未提供）"}`,
    `测试类型：${testType}；用例等级：${level}；生成数量：${count}`,
    "要求：",
    "1. 每条用例的步骤要具体可执行（包含输入值、操作动作），预期结果要可判定（可观察、可断言）。",
    "2. 覆盖正常流程、异常/边界场景；步骤之间保持先后依赖关系。",
    "3. 只输出 JSON，不要输出任何解释文字或 Markdown 代码块标记。",
    "4. 输出结构固定为：",
    '{"testcases":[{"name":"用例名称","precondition":"前置条件","level":"P2","testType":"functional","notes":"备注","steps":[{"description":"步骤描述","expectedResult":"预期结果"}]}]}',
    "5. 数组长度必须等于生成数量。",
    hintLine,
  ].join("\n");
}

/**
 * 校验并归一化模型返回的功能用例草稿。
 *
 * 模型输出不可信：字段可能缺失、类型不对、步骤为空。
 * 这里统一过滤非法草稿并补齐默认值，返回可安全入库的结构。
 */
export function normalizeFunctionalCases(
  parsed: any,
  options: FunctionalCaseOptions = {}
): FunctionalCaseDraft[] {
  const rawList: any[] = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.testcases) ? parsed.testcases : [];
  const wantCount = Math.max(1, Math.min(Number(options.count) || 1, 20));
  const out: FunctionalCaseDraft[] = [];

  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const name = String(item.name || "").trim();
    if (!name) continue;

    const steps: FunctionalCaseStepDraft[] = (Array.isArray(item.steps) ? item.steps : [])
      .filter((s: any) => s && typeof s === "object")
      .map((s: any) => ({
        description: String(s.description ?? s.step ?? "").trim(),
        expectedResult: String(s.expectedResult ?? s.expected ?? s.result ?? "").trim(),
      }))
      .filter((s: FunctionalCaseStepDraft) => s.description || s.expectedResult);
    // 没有步骤的用例没有执行价值，直接丢弃
    if (!steps.length) continue;

    out.push({
      name,
      precondition: String(item.precondition ?? "").trim(),
      level: String(item.level || options.level || "P2").trim(),
      testType: String(item.testType || options.testType || "functional").trim(),
      notes: String(item.notes ?? "").trim(),
      steps,
    });
    if (out.length >= wantCount) break;
  }
  return out;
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
