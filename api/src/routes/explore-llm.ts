/**
 * AI 探索共享 helper — LLM 读取 + JSON 调用 + token 记账
 *
 * 供 UI / APP 探索路由复用（接口探索 autotest-explore.ts 保持自包含不动）。
 * 读取项目激活的 ai_llm_configs（entityStore 展开为 camelCase），调用 chatComplete 并解析 JSON。
 */
import type { DatabaseSync } from "node:sqlite";
import { createId, now } from "../data/db-util.js";
import { createEntityStore } from "./autotest-api-store.js";
import { chatComplete, buildChatMessages } from "../ai/llm-client.js";
import { parseModelJson } from "./ai-orchestrator.js";

type Row = Record<string, any>;

function activeConfig(db: DatabaseSync, projectId: string): Row | null {
  const store = createEntityStore(db, "ai_llm_configs");
  const items = store.list(projectId).items as Row[];
  return items.find((c) => c.isActive === true || c.isActive === 1) || null;
}

/**
 * 读取 skill 指令文本（skills 表 skill_content，截断防超长）；skillId 为空或 skill 无内容返回 null。
 * 注入脚本型 skill（仅 entry_script 无 skill_content）返回 null。
 */
export function resolveSkillDirective(db: DatabaseSync, skillId: string, maxChars = 6000): { name: string; content: string } | null {
  if (!String(skillId || "").trim()) return null;
  const row = db.prepare("SELECT name, skill_content FROM skills WHERE id=?").get(String(skillId)) as Row | undefined;
  if (!row) return null;
  const content = String(row.skill_content || "").trim();
  if (!content) return null;
  const clipped = content.slice(0, maxChars) + (content.length > maxChars ? "\n…（已截断）" : "");
  return { name: String(row.name || "未命名 Skill"), content: clipped };
}

/**
 * 调用 LLM 并解析为 JSON 对象。
 * @param moduleKey token 用量归类（ui_explore / app_explore）
 * @throws 未配置 LLM / apiUrl 为空 / 模型未返回合法 JSON
 */
export async function exploreLlmJson(
  db: DatabaseSync, projectId: string, system: string, prompt: string, moduleKey: string,
): Promise<Row> {
  const config = activeConfig(db, projectId);
  if (!config) throw new Error("未配置可用 LLM（请在「AI 能力 → LLM 配置」中启用）");
  if (!String(config.apiUrl || "").trim()) throw new Error("当前启用的 LLM 配置缺少接口地址（apiUrl 为空），请先在「AI 能力 → LLM 配置」中补全");
  let completion: { content: string; tokensUsed?: number };
  try {
    completion = await chatComplete(
      { apiUrl: String(config.apiUrl || ""), apiKey: String(config.apiKey || ""), model: String(config.model || "") },
      buildChatMessages(system, [], prompt),
    );
  } catch (err: any) {
    throw new Error(`LLM 调用失败：${err?.message || err}`);
  }
  const total = Number(completion.tokensUsed) || 0;
  if (total > 0) {
    db.prepare("INSERT INTO ai_token_usage (id, project_id, created_at, updated_at, config_id, session_id, module_key, input_tokens, output_tokens, total_tokens) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(createId(), projectId, now(), now(), String(config.id || ""), "", moduleKey, 0, 0, total);
  }
  const parsed = parseModelJson(completion.content);
  if (!parsed || typeof parsed !== "object") throw new Error("模型未返回合法 JSON");
  return parsed as Row;
}
