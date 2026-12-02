/**
 * WHartTest 风格接口调试 — POST /interfaces/:id/run
 *
 * 复用既有 api-test-runner 的 runApiTest（真实 HTTP 请求 + 断言 + 变量提取）。
 */
import { Router } from "express";
import { getDb } from "../data/db.js";
import { runApiTest, type KeyValueItem } from "../api-test-runner.js";
import { parseInterfaceBody } from "../wharttest/interface-detail.js";

const router = Router();

function parseJson<T>(raw: any, fallback: T): T {
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw !== "string") return raw as T;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

interface RunBody {
  projectId?: string;
  environmentId?: string;
  method?: string;
  url?: string;
  headers?: KeyValueItem[];
  params?: KeyValueItem[];
  pathParams?: KeyValueItem[];
  body?: any;
  validators?: any[];
  variables?: Record<string, string>;
}

/** POST /:id/run — 调试单个接口定义 */
router.post("/:id/run", async (req, res) => {
  const projectId = String(req.query.projectId || req.body?.projectId || "");
  const id = req.params.id;
  const db = getDb();

  const row = db.prepare("SELECT * FROM api_interfaces WHERE id=? AND project_id=?").get(id, projectId) as Record<string, any> | undefined;
  if (!row) { res.status(404).json({ error: "接口定义不存在" }); return; }

  const body = (req.body || {}) as RunBody;
  const storedBody = parseInterfaceBody(row.body);

  const definition: {
    name: string;
    method: string;
    url: string;
    headers: KeyValueItem[];
    queryParams: KeyValueItem[];
    bodyType: "none" | "json" | "text" | "form";
    body: string;
    environmentId: string;
    variables: Record<string, string>;
    assertions: Array<{ source: string; operator: string; target?: string; expected: string }>;
  } = {
    name: String(row.name || "接口调试"),
    method: String(body.method || row.method || "GET").toUpperCase(),
    url: String(body.url ?? row.url ?? ""),
    headers: Array.isArray(body.headers) ? body.headers : parseJson<KeyValueItem[]>(row.headers, []),
    queryParams: Array.isArray(body.params) ? body.params : parseJson<KeyValueItem[]>(row.params, []),
    bodyType: storedBody.type === "none" ? "none" : storedBody.type === "form" ? "form" : storedBody.type === "json" ? "json" : "text",
    body: typeof storedBody.content === "string"
      ? storedBody.content
      : storedBody.content && Array.isArray(storedBody.content)
        ? JSON.stringify(storedBody.content)
        : "",
    environmentId: String(body.environmentId || ""),
    variables: body.variables && typeof body.variables === "object" ? body.variables : {},
    assertions: [],
  };

  // 断言：把 WHartTest validators（{eq:[target,expected]}）映射为 runner 的 assertions
  const validators = Array.isArray(body.validators) ? body.validators : [];
  for (const v of validators) {
    if (!v || typeof v !== "object") continue;
    if (Array.isArray(v.eq) && v.eq.length === 2) {
      const [target, expected] = v.eq;
      const t = String(target);
      definition.assertions.push(
        t === "status_code" || t === "status"
          ? { source: "status", operator: "equals", expected: String(expected) }
          : { source: "json", operator: "equals", target: t, expected: String(expected) }
      );
    }
  }
  if (!definition.assertions.length) {
    definition.assertions.push({ source: "status", operator: "equals", expected: "200" });
  }

  try {
    const result: any = await runApiTest(definition as any);
    res.json({
      status_code: result.status_code ?? null,
      elapsed: result.duration ?? 0,
      response: {
        content: result.response_body ?? "",
        content_size: result.response_size ?? 0,
        headers: parseJson<Record<string, string>>(result.response_headers, {}),
      },
      request: {
        method: definition.method,
        url: definition.url,
        headers: definition.headers,
        body: definition.body,
      },
      validation_results: parseJson<any[]>(result.assertion_results, []),
      extracted_variables: {},
      error_message: result.error_message || "",
      status: result.status,
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "接口调试失败" });
  }
});

export default router;
