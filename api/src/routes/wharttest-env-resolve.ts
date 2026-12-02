/**
 * WHartTest API 自动化 — 环境继承解析（纯函数）
 */
export interface EnvVariableInput {
  name: string;
  value: string;
  type?: string;
  isSensitive?: boolean;
}

export interface EnvInput {
  id: string;
  parentId?: string;
  variables?: EnvVariableInput[];
}

/** 沿 parentId 链检测环（从指定节点出发） */
export function detectEnvCycle(startId: string, envs: EnvInput[]): boolean {
  const map = new Map(envs.map((e) => [e.id, e]));
  const visited = new Set<string>();
  let current = map.get(startId);
  while (current) {
    if (visited.has(current.id)) return true;
    visited.add(current.id);
    if (!current.parentId) return false;
    current = map.get(current.parentId);
  }
  return false;
}

/** 按类型把字符串值转换为实际值；解析失败回退原字符串 */
export function typedValue(value: string, type?: string): any {
  switch (type) {
    case "integer": { const n = parseInt(value, 10); return Number.isFinite(n) ? n : value; }
    case "float": { const n = parseFloat(value); return Number.isFinite(n) ? n : value; }
    case "boolean": {
      if (value === "true") return true;
      if (value === "false") return false;
      return value;
    }
    case "json":
    case "list":
    case "dict": {
      try { return JSON.parse(value); } catch { return value; }
    }
    default: return value;
  }
}

/**
 * 解析环境继承链：从根到当前依次合并，子覆盖父。
 * 遇环、缺失父节点时中断，返回已解析部分。
 */
export function resolveEnvVariables(environmentId: string, envs: EnvInput[]): Record<string, any> {
  const map = new Map(envs.map((e) => [e.id, e]));
  const chain: EnvInput[] = [];
  const visited = new Set<string>();
  let current = map.get(environmentId);
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    chain.unshift(current); // 根在前，子在后
    if (!current.parentId) break;
    current = map.get(current.parentId);
  }
  const result: Record<string, any> = {};
  for (const env of chain) {
    for (const v of env.variables || []) {
      if (!v.name) continue;
      result[v.name] = typedValue(v.value, v.type);
    }
  }
  return result;
}
