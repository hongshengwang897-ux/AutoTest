/**
 * AutoTest 改造 — 端到端冒烟回归脚本
 *
 * Node 22 原生 fetch，无第三方依赖。
 * 用法：先启动后端（cd api && npm run dev），再 `node tests/smoke-autotest.mjs`。
 * 可用 SMOKE_BASE 覆盖目标地址（默认 http://127.0.0.1:3001）。
 * 任一步骤返回非 2xx 即打印 FAIL 并 exit(1)；全部通过打印 SMOKE OK。
 */
const BASE = process.env.SMOKE_BASE || "http://127.0.0.1:3001";

const steps = [];

async function step(name, fn) {
  steps.push(name);
  const res = await fn();
  if (!res.ok) {
    console.error(`FAIL at ${name}: HTTP ${res.status}`, res.data ?? "");
    process.exit(1);
  }
  return res.data;
}

async function j(method, url, body) {
  const r = await fetch(BASE + url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const isJson = r.headers.get("content-type")?.includes("json");
  const data = isJson ? await r.json() : null;
  return { ok: r.ok, status: r.status, data };
}

async function main() {
  // ── 健康检查 & 项目 ──
  await step("health", () => j("GET", "/api/health"));
  const projects = await step("list projects", () => j("GET", "/api/projects"));
  const projectId = projects?.items?.[0]?.id ?? "";

  // ── 接口自动化：模块 → 接口 → 用例 → 步骤 ──
  const apiModule = await step("create api module", () =>
    j("POST", "/api/autotest/api/modules", { projectId, name: "smoke" }));
  const apiInterface = await step("create interface", () =>
    j("POST", "/api/autotest/api/interfaces", {
      projectId, moduleId: apiModule?.id ?? "", name: "smoke-health",
      method: "GET", url: "http://127.0.0.1:3001/api/health",
    }));
  const testcase = await step("create testcase", () =>
    j("POST", "/api/autotest/api/testcases", { projectId, name: "smoke-case" }));
  const stepRow = await step("add testcase step", () =>
    j("POST", `/api/autotest/api/testcases/${testcase?.id}/steps`, {
      projectId, name: "smoke-step",
      interfaceData: {
        method: "GET",
        url: "http://127.0.0.1:3001/api/health",
        headers: [], params: [], body: {},
        validators: [{ eq: ["status_code", 200] }],
      },
      originInterfaceId: apiInterface?.id ?? "",
    }));

  // ── 任务套件：建套件 → 挂用例 → 执行 → 查报告 ──
  const suite = await step("create task-suite", () =>
    j("POST", "/api/autotest/api/task-suites", { projectId, name: "smoke-suite" }));
  await step("add suite case", () =>
    j("POST", `/api/autotest/api/task-suites/${suite?.id}/cases`, {
      projectId, caseType: "scenario", caseId: testcase?.id ?? "",
    }));
  const run = await step("run suite", () =>
    j("POST", `/api/autotest/api/task-suites/${suite?.id}/run`, { projectId }));
  const reportId = run?.reportId ?? "";
  if (!reportId) {
    console.error("FAIL at run suite: no reportId in response", run);
    process.exit(1);
  }
  const report = await step("get report", () =>
    j("GET", `/api/autotest/api/reports/${reportId}?projectId=${encodeURIComponent(projectId)}`));
  if (!report || !Array.isArray(report.details)) {
    console.error("FAIL at get report: missing details", report);
    process.exit(1);
  }

  // ── AI 能力：建配置 → 删除（isActive=false，不触发真实 LLM 调用） ──
  const aiConfig = await step("create ai config", () =>
    j("POST", "/api/ai/configs", {
      projectId, name: "smoke", isActive: false,
      apiUrl: "http://localhost:9", model: "x",
    }));
  await step("delete ai config", () =>
    j("DELETE", `/api/ai/configs/${aiConfig?.id}?projectId=${encodeURIComponent(projectId)}`));

  // ── UI 自动化：模块 → 页面 → 元素 → 步骤 → 用例 → 提交执行 → 逆序删除 ──
  const uiModule = await step("create ui module", () =>
    j("POST", "/api/autotest/ui/modules", { projectId, name: "smoke-ui" }));
  const uiPage = await step("create ui page", () =>
    j("POST", "/api/autotest/ui/pages", { projectId, moduleId: uiModule?.id ?? "", name: "smoke-page" }));
  const uiElement = await step("create ui element", () =>
    j("POST", "/api/autotest/ui/elements", {
      projectId, pageId: uiPage?.id ?? "", name: "smoke-el",
      locatorType: "css", locatorValue: "#smoke",
    }));
  const uiPageStep = await step("create ui page step", () =>
    j("POST", "/api/autotest/ui/page-steps", {
      projectId, pageId: uiPage?.id ?? "", name: "smoke-step",
    }));
  const uiStepDetail = await step("create ui step detail", () =>
    j("POST", "/api/autotest/ui/page-step-details", {
      projectId, pageStepId: uiPageStep?.id ?? "", stepType: 0,
      elementId: uiElement?.id ?? "", stepSort: 0, opeKey: "click", opeValue: "{}",
    }));
  const uiCase = await step("create ui testcase", () =>
    j("POST", "/api/autotest/ui/testcases", { projectId, name: "smoke-ui-case", level: "P2", status: "draft" }));
  const uiCaseStep = await step("create ui case step", () =>
    j("POST", "/api/autotest/ui/case-step-details", {
      projectId, testCaseId: uiCase?.id ?? "", pageStepId: uiPageStep?.id ?? "", caseSort: 0,
    }));
  // 真实执行为后台异步：提交后立即返回 executionId（status=1 执行中），结果回写执行记录
  const uiRun = await step("run ui testcase", () =>
    j("POST", `/api/autotest/ui/testcases/${uiCase?.id}/run`, { projectId }));
  if (!uiRun?.executionId) throw new Error("UI 用例执行未返回 executionId");
  await step("delete ui case step", () =>
    j("DELETE", `/api/autotest/ui/case-step-details/${uiCaseStep?.id}?projectId=${encodeURIComponent(projectId)}`));
  await step("delete ui testcase", () =>
    j("DELETE", `/api/autotest/ui/testcases/${uiCase?.id}?projectId=${encodeURIComponent(projectId)}`));
  await step("delete ui step detail", () =>
    j("DELETE", `/api/autotest/ui/page-step-details/${uiStepDetail?.id}?projectId=${encodeURIComponent(projectId)}`));
  await step("delete ui page step", () =>
    j("DELETE", `/api/autotest/ui/page-steps/${uiPageStep?.id}?projectId=${encodeURIComponent(projectId)}`));
  await step("delete ui element", () =>
    j("DELETE", `/api/autotest/ui/elements/${uiElement?.id}?projectId=${encodeURIComponent(projectId)}`));
  await step("delete ui page", () =>
    j("DELETE", `/api/autotest/ui/pages/${uiPage?.id}?projectId=${encodeURIComponent(projectId)}`));
  await step("delete ui module", () =>
    j("DELETE", `/api/autotest/ui/modules/${uiModule?.id}?projectId=${encodeURIComponent(projectId)}`));

  console.log(`SMOKE OK (${steps.length} steps)`);
}

main().catch((err) => {
  console.error("SMOKE ERROR:", err?.message || err);
  process.exit(1);
});
