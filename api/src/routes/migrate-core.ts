/**
 * WHartTest 改造 — 旧数据 → 新模型的纯映射函数
 *
 * 无 db 依赖，便于单测与复用。所有函数只做「旧行 → 新行字段」的形状转换，
 * 不做 JSON 序列化（调用方负责 stringify），不触碰数据库。
 */

/** 旧 api_cases 行（只列迁移关心的字段；headers/query_params 兼容数组或 JSON 字符串） */
export interface OldApiCase {
  name: string;
  method: string;
  url: string;
  headers: any;
  query_params: any;
  body: string;
  [key: string]: any;
}

/** 旧 elements 行 */
export interface OldElement {
  selector: string;
  selector_type: string;
  [key: string]: any;
}

/** 旧 steps_json 中的单个步骤 */
export interface OldStep {
  action: string;
  selector?: string;
  value?: string;
  description?: string;
  [key: string]: any;
}

/** api_interfaces 的 http 接口字段（JSON 字段保持结构化，由调用方 stringify） */
export function oldApiCaseToInterface(old: OldApiCase): {
  name: string;
  method: string;
  url: string;
  headers: any[];
  params: any[];
  body: string;
} {
  return {
    name: old.name ?? "",
    method: old.method || "GET",
    url: old.url ?? "",
    headers: parseArray(old.headers),
    params: parseArray(old.query_params),
    body: old.body ?? "",
  };
}

/** 旧断言 → 新 validators（仅保留 status / json，其余丢弃） */
export function oldApiCaseToValidators(assertions: any[]): { eq: [string, string] }[] {
  const out: { eq: [string, string] }[] = [];
  for (const a of assertions || []) {
    const source = String(a?.source ?? "");
    if (source === "status") {
      out.push({ eq: ["status_code", a?.expected ?? ""] });
    } else if (source === "json") {
      out.push({ eq: [String(a?.target ?? ""), a?.expected ?? ""] });
    }
    // body / header / 其他来源丢弃
  }
  return out;
}

/** 旧提取器 → 新 [{variable,path}]（丢弃 scope，丢弃空 variable） */
export function oldApiCaseToExtract(extractions: any[]): { variable: string; path: string }[] {
  const out: { variable: string; path: string }[] = [];
  for (const e of extractions || []) {
    const variable = String(e?.variable ?? "");
    if (!variable) continue;
    out.push({ variable, path: String(e?.path ?? "") });
  }
  return out;
}

/** 旧 UI 步骤 → 新 ui_page_step_details / ui_case_step_details 的 stepType 形状 */
export function oldStepsToUiSteps(steps: OldStep[]): {
  stepType: number;
  opeKey: string;
  opeValue: Record<string, any>;
  description: string;
}[] {
  const ACTION_TYPES = new Set([
    "click", "fill", "select", "hover", "check", "uncheck", "scroll", "navigate",
  ]);
  return (steps || []).map((step) => {
    const action = String(step?.action ?? "");
    const selector = step?.selector ?? "";
    const value = step?.value ?? "";
    const description = step?.description ?? "";
    if (action === "assert") {
      return { stepType: 1, opeKey: "assert", opeValue: { selector, value }, description };
    }
    if (action === "wait") {
      const ms = Number(value) || 1000;
      return { stepType: 0, opeKey: "wait", opeValue: { ms }, description };
    }
    if (ACTION_TYPES.has(action)) {
      return { stepType: 0, opeKey: action, opeValue: { selector, value }, description };
    }
    return { stepType: 5, opeKey: action, opeValue: {}, description };
  });
}

/** 旧元素选择器 → 新定位器（未知 selector_type 归为 css） */
export function oldElementToUiElement(el: OldElement): { locatorType: string; locatorValue: string } {
  const KNOWN = new Set(["css", "xpath", "text", "role"]);
  const selectorType = String(el?.selector_type ?? "");
  return {
    locatorType: KNOWN.has(selectorType) ? selectorType : "css",
    locatorValue: el?.selector ?? "",
  };
}

function parseArray(raw: any): any[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string" && raw) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}
