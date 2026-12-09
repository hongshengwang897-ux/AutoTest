import { Router } from "express";
import { all, get, insert, update, remove, createId } from "../data/db.js";
import { parsePostmanEnvironment } from "../postman-import.js";

const router = Router();

/** FIX-P1-SECRET：账号密码哨兵——GET 回传时替换为哨兵，PUT/POST 收到哨兵表示"保持原值" */
const MASKED_SENTINEL = "__AUTOTEST_MASKED__";

/** 安全解析 JSON 字符串，失败时回退默认值（DB 脏数据不应导致列表 500） */
function safeJsonParse(text: string, fallback: unknown): any {
  try { return JSON.parse(text); } catch { return fallback; }
}

/** 脱敏：账号密码替换为哨兵（FIX-P1-SECRET：此前 GET 明文回传 accounts[].password） */
function maskAccounts(accounts: any[]): any[] {
  return (accounts || []).map((acc) => {
    if (!acc || typeof acc !== "object") return acc;
    const pwd = String(acc.password ?? "");
    return { ...acc, password: pwd ? MASKED_SENTINEL : "" };
  });
}

/** 还原：入参中的哨兵替换回已存密码（按 username/name 匹配，匹配不到回退同下标）。
 *  FIX-P1-SECRET：与前端 buildSavePayload 的契约——哨兵值或**缺失 password 键**的账号都保持原密码，
 *  避免前端"原样回传"或"省略键"把真实密码覆盖成哨兵/空。 */
function restoreAccounts(incoming: any[], existingAccounts: any[]): any[] {
  const olds = Array.isArray(existingAccounts) ? existingAccounts : [];
  return (incoming || []).map((acc, idx) => {
    if (!acc || typeof acc !== "object") return acc;
    const hasPwd = acc.password !== undefined && acc.password !== null;
    const isSentinel = hasPwd && String(acc.password) === MASKED_SENTINEL;
    if (hasPwd && !isSentinel) return acc; // 新密码，直接用
    if (!hasPwd) return { ...acc, password: olds[idx]?.password ?? "" }; // 缺失键 → 保持原密码
    // 哨兵 → 按 username/name 匹配回原值，匹配不到回退同下标
    const key = acc.username ?? acc.name;
    const matched = key !== undefined
      ? olds.find((old) => old && (old.username ?? old.name) === key)
      : olds[idx];
    return { ...acc, password: matched?.password ?? "" };
  });
}

function toApi(row: Record<string, unknown>) {
  const r = row as Record<string, unknown>;
  return {
    ...row,
    scope: r.scope === "api" ? "api" : "platform",
    variables: typeof r.variables === "string" ? safeJsonParse(r.variables, {}) : (r.variables || {}),
    accounts: maskAccounts(typeof r.accounts === "string" ? safeJsonParse(r.accounts, []) : (r.accounts || [])),
  };
}

// GET /api/environments
router.get("/", (req, res) => {
  const scope = String(req.query.scope || "");
  let items = all("environments");
  if (scope === "api" || scope === "platform") items = items.filter((item) => (item.scope || "platform") === scope);
  res.json({ items: items.map(toApi) });
});

// POST /api/environments
router.post("/", (req, res) => {
  const { name } = req.body;
  if (!name) { res.status(400).json({ error: "name is required" }); return; }
  const row = {
    id: createId(),
    name,
    url: req.body.url || "",
    type: req.body.type || "dev",
    scope: req.body.scope === "api" ? "api" : "platform",
    variables: JSON.stringify(req.body.variables || {}),
    accounts: JSON.stringify(req.body.accounts || []),
    status: req.body.status || "online",
  };
  insert("environments", row);
  res.status(201).json(toApi(row));
});

// POST /api/environments/import/postman — 导入 Postman 环境导出（单环境对象或多环境数组）
router.post("/import/postman", (req, res) => {
  try {
    const body = req.body?.collection ?? req.body;
    const scope = req.body?.scope === "platform" ? "platform" : "api";
    const documents = Array.isArray(body) ? body : [body];
    if (documents.length === 0) { res.status(400).json({ error: "未找到可导入的环境数据" }); return; }

    const imported: Record<string, any>[] = [];
    const warnings: string[] = [];
    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    documents.forEach((doc: any, index: number) => {
      const parsed = parsePostmanEnvironment(doc);
      if (!parsed || !parsed.name) {
        skippedCount++;
        warnings.push(`第 ${index + 1} 个条目不是有效的 Postman 环境，已跳过`);
        return;
      }
      const existing = all("environments").find((item) => String(item.name) === parsed.name);
      const row = {
        name: parsed.name,
        url: parsed.url,
        type: existing?.type || "dev",
        scope,
        variables: JSON.stringify(parsed.variables),
        accounts: JSON.stringify(existing?.accounts || []),
        status: existing?.status || "online",
      };
      let id: string;
      if (existing) {
        id = existing.id;
        update("environments", id, row);
        updatedCount++;
      } else {
        id = createId();
        insert("environments", { id, ...row });
        createdCount++;
      }
      // 变量同步写入 api_env_variables（「环境变量」页签读的是这张表，不写则导入的变量看不到）
      for (const [name, value] of Object.entries(parsed.variables)) {
        const srcId = `${id}#${name}`;
        const existingVar = all("api_env_variables").find(
          (v) => String(v.environment_id) === id && String(v.name) === name,
        );
        if (existingVar) {
          update("api_env_variables", String(existingVar.id), { value: String(value ?? ""), updated_at: new Date().toISOString() });
        } else {
          insert("api_env_variables", {
            id: createId(),
            project_id: String(req.body?.projectId || ""),
            source_id: srcId,
            source_table: "environments",
            environment_id: id,
            name,
            value: String(value ?? ""),
            type: "string",
            description: "",
            is_sensitive: 0,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });
        }
      }
      if (parsed.skippedCount > 0) warnings.push(`${parsed.name}: ${parsed.skippedCount} 个已禁用变量未导入`);
      imported.push(toApi({ id, ...row, variables: parsed.variables, accounts: existing?.accounts || [] }));
    });

    if (imported.length === 0) { res.status(400).json({ error: "未找到可导入的环境数据" }); return; }
    res.status(createdCount > 0 ? 201 : 200).json({
      kind: "environments",
      imported: createdCount,
      updated: updatedCount,
      skipped: skippedCount,
      environments: imported,
      warnings,
    });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "Postman 环境导入失败" });
  }
});

// GET /api/environments/:id
router.get("/:id", (req, res) => {
  const item = get("environments", req.params.id);
  if (!item) { res.status(404).json({ error: "not found" }); return; }
  res.json(toApi(item));
});

// PUT /api/environments/:id
router.put("/:id", (req, res) => {
  const existing = get("environments", req.params.id);
  if (!existing) { res.status(404).json({ error: "not found" }); return; }
  const data: Record<string, unknown> = {};
  if (req.body.name !== undefined) data.name = req.body.name;
  if (req.body.url !== undefined) data.url = req.body.url;
  if (req.body.type !== undefined) data.type = req.body.type;
  if (req.body.scope !== undefined) data.scope = req.body.scope === "api" ? "api" : "platform";
  if (req.body.variables !== undefined) data.variables = JSON.stringify(req.body.variables);
  if (req.body.accounts !== undefined) {
    // FIX-P1-SECRET：入参里的密码哨兵还原为已存密码，避免前端"原样回传"把真实密码覆盖成哨兵
    const oldAccounts = typeof existing.accounts === "string" ? safeJsonParse(existing.accounts, []) : (existing.accounts || []);
    data.accounts = JSON.stringify(restoreAccounts(req.body.accounts, oldAccounts));
  }
  if (req.body.status !== undefined) data.status = req.body.status;
  update("environments", req.params.id, data);
  const updated = get("environments", req.params.id);
  res.json(toApi(updated || {}));
});

// DELETE /api/environments/:id
router.delete("/:id", (req, res) => {
  const ok = remove("environments", req.params.id);
  if (!ok) { res.status(404).json({ error: "not found" }); return; }
  // 级联删除该环境下的所有变量，避免孤儿数据（环境变量页签按 environment_id 隔离）
  const orphans = all("api_env_variables").filter((v) => String(v.environment_id || "") === req.params.id);
  for (const v of orphans) remove("api_env_variables", String(v.id));
  res.json({ ok: true, removedVariables: orphans.length });
});

export default router;
