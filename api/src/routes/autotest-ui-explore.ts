/**
 * UI 自动化 AI 探索（对齐 WHartTest 探索）
 *
 * POST /explore/preview — 需求描述 → LLM 设计探索计划（页面 + 元素 + 场景用例 + 步骤），不落库
 * POST /explore/apply   — 落地：自动创建页面/元素/页面步骤/步骤明细/测试用例/用例步骤
 *
 * 步骤用 pageKey + elementKey 引用，落地时解析为真实 id；操作与定位类型按白名单校验。
 */
import { Router } from "express";
import { getDb } from "../data/db.js";
import { createEntityStore } from "./autotest-api-store.js";
import { exploreLlmJson, resolveSkillDirective } from "./explore-llm.js";
import { classifyOperation, LOCATOR_TYPES, PAGE_OPERATIONS } from "../autotest/ui-step-mapping.js";

const router = Router();
const pid = (req: any) => String(req.query.projectId || req.body?.projectId || "");

const MAX_PAGES = 12;
const MAX_ELEMENTS = 20;
const MAX_CASES = 12;
const MAX_STEPS = 15;

function normLocator(t: unknown): string {
  const s = String(t || "").trim().toLowerCase();
  return (LOCATOR_TYPES as readonly string[]).includes(s) ? s : "css";
}

function levelOf(v: unknown): string {
  const s = String(v || "").trim().toUpperCase();
  return ["P0", "P1", "P2", "P3"].includes(s) ? s : "P2";
}

const SYSTEM = `你是资深 UI 自动化测试专家（AutoTest 探索模式）。根据需求设计探索式 UI 测试计划。
可用定位类型（locatorType）：css、xpath、text、role、label、placeholder、test_id、id、name。
可用操作（opeKey）：页面级 goto/reload/go_back/go_forward/wait/wait_load/screenshot；元素级 click/dblclick/right_click/fill/type/clear/check/uncheck/select/hover/press/upload；断言 assert_visible/assert_hidden/assert_text/assert_value/assert_url/assert_title/assert_count。
规则：
1. 先定义页面 pages（每页含若干关键元素 elements，元素用简短英文 key 标识，如 username/loginBtn）；
2. 用例 cases 的每个步骤用 pageKey + elementKey 引用已定义元素；goto/断言类可无 elementKey；
3. opeValue 用对象：fill/type 传 {"value":"输入内容"}，assert_text 传 {"expected":"期望文本"}，goto 传 {"url":"/login"}；
4. 覆盖正常流程与异常/边界（错误凭据、必填校验等）；每用例 2-6 步；
5. 只输出 JSON，不要解释文字或 Markdown 代码块标记。
输出结构：
{"summary":"探索思路","pages":[{"key":"login","name":"登录页","url":"/login","elements":[{"key":"username","name":"用户名输入框","locatorType":"css","locatorValue":"#username"}]}],"cases":[{"name":"正常登录","level":"P0","summary":"","steps":[{"pageKey":"login","elementKey":"username","opeKey":"fill","opeValue":{"value":"admin"},"name":"输入用户名"}]}]}`;

/** 归一化 LLM 计划：清洗 pages/cases，标注每步合法性与 selector 预览 */
function normalizePlan(raw: any): { summary: string; pages: any[]; cases: any[] } {
  const pages: any[] = (Array.isArray(raw.pages) ? raw.pages : []).slice(0, MAX_PAGES).map((p: any) => {
    const key = String(p.key || p.name || "").trim();
    const elements = (Array.isArray(p.elements) ? p.elements : []).slice(0, MAX_ELEMENTS).map((e: any) => ({
      key: String(e.key || e.name || "").trim(),
      name: String(e.name || "").trim(),
      locatorType: normLocator(e.locatorType),
      locatorValue: String(e.locatorValue || "").trim(),
    })).filter((e: any) => e.name && e.locatorValue);
    return { key, name: String(p.name || "").trim(), url: String(p.url || "").trim(), elements };
  }).filter((p: any) => p.name);

  const elByPageKey = new Map<string, Map<string, any>>();
  for (const p of pages) {
    const m = new Map<string, any>();
    for (const e of p.elements) m.set(e.key, e);
    elByPageKey.set(p.key, m);
  }

  const cases: any[] = (Array.isArray(raw.cases) ? raw.cases : []).slice(0, MAX_CASES).map((c: any) => {
    const steps = (Array.isArray(c.steps) ? c.steps : []).slice(0, MAX_STEPS).map((s: any) => {
      const opeKey = String(s.opeKey || "").trim().toLowerCase();
      const kind = classifyOperation(opeKey);
      const pageKey = String(s.pageKey || "").trim();
      const elementKey = String(s.elementKey || "").trim();
      const el = elementKey ? elByPageKey.get(pageKey)?.get(elementKey) : undefined;
      const valid = kind !== "unknown" && (kind !== "element" || !!el);
      return {
        name: String(s.name || opeKey).slice(0, 100),
        pageKey, elementKey, opeKey, kind,
        opeValue: s.opeValue && typeof s.opeValue === "object" && !Array.isArray(s.opeValue) ? s.opeValue : {},
        selectorPreview: el ? `${el.locatorType}=${el.locatorValue}` : (PAGE_OPERATIONS.has(opeKey) || kind === "assert" ? "（页面/断言）" : "（缺元素）"),
        valid,
      };
    });
    return {
      name: String(c.name || "").trim().slice(0, 100),
      level: levelOf(c.level),
      summary: String(c.summary || ""),
      stepCount: steps.length,
      validStepCount: steps.filter((s: any) => s.valid).length,
      steps,
    };
  }).filter((c: any) => c.name && c.stepCount);

  return { summary: String(raw.summary || ""), pages, cases };
}

router.post("/preview", async (req, res) => {
  try {
    const projectId = pid(req);
    if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
    const requirement = String(req.body?.requirement || "").trim();
    if (!requirement) { res.status(400).json({ error: "请填写需求描述" }); return; }
    const baseUrl = String(req.body?.baseUrl || "").trim();
    const userHint = String(req.body?.userHint || "").trim();
    const want = Math.max(1, Math.min(Number(req.body?.caseCount) || 5, 10));
    const db = getDb();

    const promptLines = [
      `需求描述：${requirement}`,
      baseUrl ? `被测站点 baseUrl：${baseUrl}（页面 url 用相对路径即可）` : "（未提供 baseUrl，页面 url 用相对路径）",
      `期望用例数量：约 ${want} 个（不超过 ${want}）`,
      userHint ? `用户补充要求：${userHint}` : "",
    ];
    const skill = resolveSkillDirective(db, String(req.body?.skillId || ""));
    if (skill) promptLines.push(`【用户选择的技能指令：${skill.name}】\n请在设计探索计划时遵循以下技能要求：\n${skill.content}`);

    const raw = await exploreLlmJson(db, projectId, SYSTEM, promptLines.filter(Boolean).join("\n"), "ui_explore");
    const plan = normalizePlan(raw);
    if (!plan.cases.length) throw new Error("模型未产出任何有效用例");

    res.json({
      summary: plan.summary,
      pages: plan.pages,
      cases: plan.cases,
      pageTotal: plan.pages.length,
      elementTotal: plan.pages.reduce((sum, p) => sum + p.elements.length, 0),
      caseTotal: plan.cases.length,
      stepTotal: plan.cases.reduce((sum, c) => sum + c.validStepCount, 0),
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "探索失败" });
  }
});

router.post("/apply", async (req, res) => {
  try {
    const projectId = pid(req);
    if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
    const moduleId = String(req.body?.moduleId || "").trim();
    const plan = req.body?.plan;
    const normalized = normalizePlan(plan || {});
    if (!normalized.cases.length) { res.status(400).json({ error: "探索计划中没有有效用例" }); return; }

    const db = getDb();
    const pageStore = createEntityStore(db, "ui_pages");
    const elStore = createEntityStore(db, "ui_elements");
    const psStore = createEntityStore(db, "ui_page_steps");
    const pdStore = createEntityStore(db, "ui_page_step_details");
    const tcStore = createEntityStore(db, "ui_testcases");
    const csStore = createEntityStore(db, "ui_case_step_details");

    const pageIdByKey = new Map<string, string>();
    const elIdByKey = new Map<string, string>();
    let pageTotal = 0;
    let elementTotal = 0;

    for (const p of normalized.pages) {
      const page = pageStore.create({ projectId, moduleId, name: p.name, url: p.url, description: "" });
      pageTotal += 1;
      const pageId = String((page as any).id);
      if (p.key) pageIdByKey.set(p.key, pageId);
      for (const e of p.elements) {
        const el = elStore.create({ projectId, pageId, name: e.name, locatorType: e.locatorType, locatorValue: e.locatorValue });
        elementTotal += 1;
        if (p.key && e.key) elIdByKey.set(`${p.key}::${e.key}`, String((el as any).id));
      }
    }

    const createdCases: any[] = [];
    for (const c of normalized.cases) {
      const validSteps = c.steps.filter((s: any) => s.valid);
      if (!validSteps.length) continue;
      const tc = tcStore.create({ projectId, moduleId, name: c.name, level: c.level, description: c.summary, status: "draft" });
      const firstPageId = pageIdByKey.get(validSteps[0].pageKey) || "";
      const ps = psStore.create({ projectId, moduleId, pageId: firstPageId, name: `${c.name} 流程`, description: c.summary, status: 0 });
      const psId = String((ps as any).id);
      validSteps.forEach((s: any, i: number) => {
        const elementId = s.elementKey ? (elIdByKey.get(`${s.pageKey}::${s.elementKey}`) || "") : "";
        pdStore.create({ projectId, pageStepId: psId, stepType: 0, elementId, stepSort: i, opeKey: s.opeKey, opeValue: s.opeValue, description: s.name });
      });
      csStore.create({ projectId, testCaseId: String((tc as any).id), pageStepId: psId, caseSort: 0, status: "pending" });
      createdCases.push({ id: String((tc as any).id), name: c.name, stepCount: validSteps.length });
    }

    if (!createdCases.length) { res.status(400).json({ error: "计划中没有可落地的有效用例（步骤缺少已登记元素）" }); return; }

    res.json({
      ok: true,
      pageTotal,
      elementTotal,
      caseTotal: createdCases.length,
      stepTotal: createdCases.reduce((sum, x) => sum + x.stepCount, 0),
      cases: createdCases,
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "落地失败" });
  }
});

export default router;
