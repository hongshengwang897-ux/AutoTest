/**
 * APP 自动化 AI 探索（对齐 WHartTest 探索）
 *
 * POST /explore/preview — 需求描述 → LLM 设计探索计划（应用 + 场景用例 + Appium 步骤），不落库
 * POST /explore/apply   — 落地：自动创建模块（可选）+ 测试用例 + 步骤（复用 upsertAppTestcase）
 *
 * 步骤动作/定位类型按 APP 白名单校验；落地前用 validateSteps 过滤非法步骤。
 */
import { Router } from "express";
import { getDb } from "../data/db.js";
import { all } from "../data/db.js";
import { createEntityStore } from "./autotest-api-store.js";
import { exploreLlmJson, resolveSkillDirective } from "./explore-llm.js";
import { upsertAppTestcase } from "./autotest-app-store.js";
import { validateSteps, APP_ACTIONS, LOCATOR_STRATEGIES } from "./autotest-app-runner.js";

const router = Router();
const pid = (req: any) => String(req.query.projectId || req.body?.projectId || "");

const MAX_CASES = 12;
const MAX_STEPS = 15;

function levelOf(v: unknown): string {
  const s = String(v || "").trim().toUpperCase();
  return ["P0", "P1", "P2", "P3"].includes(s) ? s : "P2";
}
function normAction(a: unknown): string {
  const s = String(a || "").trim().toLowerCase();
  return (APP_ACTIONS as readonly string[]).includes(s) ? s : "click";
}
function normStrategy(st: unknown): string {
  const s = String(st || "").trim().toLowerCase();
  return (LOCATOR_STRATEGIES as readonly string[]).includes(s) ? s : "accessibility id";
}

const SYSTEM = `你是资深移动端（Appium）自动化测试专家（AutoTest 探索模式）。根据需求设计 APP 探索式测试计划。
可用动作（action）：launch_app、click、input、swipe、back、wait、assert、screenshot、close_app。
可用定位策略（locatorStrategy）：accessibility id、id、xpath、class name、android uiautomator、ios predicate string、ios class chain。
规则：
1. 每个用例是一组有序步骤；click/input/assert 需给出 locatorValue；input 需给出 text（输入内容）；
2. launch_app/close_app/back/screenshot/wait 一般无需定位；
3. 覆盖正常流程与异常/边界（错误输入、空提交、返回取消等）；每用例 2-6 步；
4. 每步给出 description（做什么）与 expectedResult（预期现象）；
5. 只输出 JSON，不要解释文字或 Markdown 代码块标记。
输出结构：
{"summary":"探索思路","appName":"被测应用名","cases":[{"name":"用例名","level":"P0","precondition":"前置","steps":[{"action":"click","locatorStrategy":"accessibility id","locatorValue":"login_btn","text":"","description":"点击登录","expectedResult":"进入首页"}]}]}`;

function normalizePlan(raw: any): { summary: string; appName: string; cases: any[] } {
  const cases: any[] = (Array.isArray(raw.cases) ? raw.cases : []).slice(0, MAX_CASES).map((c: any) => {
    const steps = (Array.isArray(c.steps) ? c.steps : []).slice(0, MAX_STEPS).map((s: any) => ({
      action: normAction(s.action),
      locatorStrategy: normStrategy(s.locatorStrategy),
      locatorValue: String(s.locatorValue || "").trim(),
      text: String(s.text || ""),
      timeout: Math.max(1, Math.min(Number(s.timeout) || 10, 60)),
      description: String(s.description || "").slice(0, 120),
      expectedResult: String(s.expectedResult || "").slice(0, 120),
    }));
    return {
      name: String(c.name || "").trim().slice(0, 100),
      level: levelOf(c.level),
      precondition: String(c.precondition || "").slice(0, 200),
      stepCount: steps.length,
      steps,
    };
  }).filter((c: any) => c.name && c.stepCount);
  return { summary: String(raw.summary || ""), appName: String(raw.appName || "").trim(), cases };
}

router.post("/preview", async (req, res) => {
  try {
    const projectId = pid(req);
    if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
    const requirement = String(req.body?.requirement || "").trim();
    if (!requirement) { res.status(400).json({ error: "请填写需求描述" }); return; }
    const userHint = String(req.body?.userHint || "").trim();
    const want = Math.max(1, Math.min(Number(req.body?.caseCount) || 5, 10));
    const db = getDb();

    const promptLines = [
      `需求描述：${requirement}`,
      `期望用例数量：约 ${want} 个（不超过 ${want}）`,
      userHint ? `用户补充要求：${userHint}` : "",
    ];
    const skill = resolveSkillDirective(db, String(req.body?.skillId || ""));
    if (skill) promptLines.push(`【用户选择的技能指令：${skill.name}】\n请在设计探索计划时遵循以下技能要求：\n${skill.content}`);

    const raw = await exploreLlmJson(db, projectId, SYSTEM, promptLines.filter(Boolean).join("\n"), "app_explore");
    const plan = normalizePlan(raw);
    if (!plan.cases.length) throw new Error("模型未产出任何有效用例");

    // 预校验：给前端展示每用例是否可落地（动作/定位完整性）
    const cases = plan.cases.map((c) => {
      const errors = validateSteps(c.steps as any);
      return { ...c, valid: errors.length === 0, invalidReason: errors.length ? (errors[0].errors || []).join("；") : "" };
    });

    res.json({
      summary: plan.summary,
      appName: plan.appName,
      cases,
      caseTotal: cases.length,
      stepTotal: cases.filter((c) => c.valid).reduce((sum, c) => sum + c.stepCount, 0),
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "探索失败" });
  }
});

router.post("/apply", async (req, res) => {
  try {
    const projectId = pid(req);
    if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
    const plan = req.body?.plan;
    const normalized = normalizePlan(plan || {});
    if (!normalized.cases.length) { res.status(400).json({ error: "探索计划中没有有效用例" }); return; }

    const db = getDb();

    // 可选：创建/复用一个模块承载探索用例
    let moduleId = String(req.body?.moduleId || "").trim();
    let moduleCreated = false;
    if (!moduleId && req.body?.createModule) {
      const moduleName = String(req.body?.moduleName || "").trim() || (normalized.appName ? `${normalized.appName} 探索` : "AI 探索");
      const hit = (all("app_modules") as any[]).find((m) => String(m.project_id) === projectId && String(m.name) === moduleName);
      if (hit) {
        moduleId = String(hit.id);
      } else {
        const store = createEntityStore(db, "app_modules");
        const created = store.create({ projectId, name: moduleName, parentId: "", level: 1, sortOrder: (all("app_modules") as any[]).length + 1 });
        moduleId = String((created as any).id);
        moduleCreated = true;
      }
    }

    const createdCases: any[] = [];
    for (const c of normalized.cases) {
      if (validateSteps(c.steps as any).length) continue; // 跳过非法用例，不产生半成品
      const result = upsertAppTestcase(db, projectId, {
        moduleId, name: c.name, level: c.level, precondition: c.precondition,
        description: c.precondition, status: "draft", tags: ["AI 探索"],
        steps: c.steps,
      });
      createdCases.push({ id: String((result as any).id), name: c.name, stepCount: c.stepCount });
    }

    if (!createdCases.length) { res.status(400).json({ error: "计划中没有可落地的有效用例（存在非法步骤）" }); return; }

    res.json({
      ok: true,
      caseTotal: createdCases.length,
      stepTotal: createdCases.reduce((sum, x) => sum + x.stepCount, 0),
      moduleCreated,
      cases: createdCases,
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "落地失败" });
  }
});

export default router;
