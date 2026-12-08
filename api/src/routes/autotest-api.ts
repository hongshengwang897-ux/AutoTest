import { Router } from "express";
import { all, getDb } from "../data/db.js";
import { crudRouter } from "./autotest-entities.js";
import { resolveEnvVariables, detectEnvCycle } from "./autotest-env-resolve.js";
import { createCaseStore } from "./autotest-cases.js";
import { createTaskStore } from "./autotest-tasks.js";
import apiDocRouter from "./autotest-api-doc.js";
import interfaceRunRouter from "./autotest-interface-run.js";
import exploreRouter from "./autotest-explore.js";

const router = Router();
const caseStore = createCaseStore(getDb());
const taskStore = createTaskStore(getDb());

// 8 类实体通用 CRUD
router.use("/modules", crudRouter("api_modules"));
// 导入/导出与调试必须先于通用 CRUD 注册，避免被 /interfaces/:id 拦截
router.use("/interfaces", apiDocRouter);
router.use("/interfaces", interfaceRunRouter);
router.use("/interfaces", crudRouter("api_interfaces"));
router.use("/global-headers", crudRouter("api_global_headers"));
router.use("/db-configs", crudRouter("api_db_configs"));
router.use("/functions", crudRouter("api_functions"));
router.use("/tags", crudRouter("api_tags"));
router.use("/case-groups", crudRouter("api_case_groups"));

// 环境变量 CRUD + 继承解析
const envVarsRouter = crudRouter("api_env_variables");
envVarsRouter.get("/resolve/:environmentId", (req, res) => {
  const projectId = String(req.query.projectId || "");
  const environmentId = req.params.environmentId;
  const envs = all("environments").map((e) => ({
    id: String(e.id),
    parentId: String(e.parent_id || ""),
  }));
  const variables = all("api_env_variables")
    .filter((v) => !projectId || String(v.project_id) === projectId)
    .map((v) => ({
      environmentId: String(v.environment_id || ""),
      name: String(v.name),
      value: String(v.value || ""),
      type: String(v.type || "string"),
      isSensitive: !!v.is_sensitive,
    }));
  // 按环境归组后交给纯函数解析继承链
  const byEnv = new Map<string, typeof variables>();
  for (const v of variables) {
    const list = byEnv.get(v.environmentId) || [];
    list.push(v);
    byEnv.set(v.environmentId, list);
  }
  const envInputs = envs.map((e) => ({ ...e, variables: byEnv.get(e.id) || [] }));
  if (detectEnvCycle(environmentId, envInputs)) {
    res.status(400).json({ error: "环境继承链存在环" });
    return;
  }
  res.json({ variables: resolveEnvVariables(environmentId, envInputs) });
});
router.use("/env-variables", envVarsRouter);
// AI 智能探索（preview / apply）— 独立前缀，避免与通用 CRUD 冲突
router.use("/explore", exploreRouter);

// ── 场景用例 ──
const pid = (req: any, source: "query" | "body" = "query") => {
  const raw = source === "query" ? req.query?.projectId : (req.body?.projectId ?? req.query?.projectId);
  return raw == null ? "" : String(raw);
};
router.get("/testcases", (req, res) => { const items = caseStore.listScenarios(String(req.query.projectId || "")); res.json({ items, total: items.length }); });
router.get("/testcases/:id", (req, res) => {
  const projectId = pid(req);
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  const item = caseStore.getScenario(projectId, req.params.id);
  if (!item) { res.status(404).json({ error: "not found" }); return; }
  res.json(item);
});
router.post("/testcases", (req, res) => {
  const projectId = pid(req, "body");
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  res.status(201).json(caseStore.createScenario(projectId, req.body || {}));
});
router.put("/testcases/:id", (req, res) => {
  const projectId = pid(req, "body");
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  const item = caseStore.updateScenario(projectId, req.params.id, req.body || {});
  if (!item) { res.status(404).json({ error: "not found" }); return; }
  res.json(item);
});
router.delete("/testcases/:id", (req, res) => {
  const projectId = pid(req);
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  if (!caseStore.removeScenario(projectId, req.params.id)) { res.status(404).json({ error: "not found" }); return; }
  res.json({ ok: true });
});
router.get("/testcases/:id/steps", (req, res) => {
  const projectId = pid(req);
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  res.json({ items: caseStore.listScenarioSteps(projectId, req.params.id) });
});
router.post("/testcases/:id/steps", (req, res) => {
  const projectId = pid(req, "body");
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  res.status(201).json(caseStore.addScenarioStep(projectId, req.params.id, req.body.name || "步骤", req.body.interfaceData || {}, req.body.originInterfaceId || ""));
});
router.put("/steps/:stepId", (req, res) => {
  const projectId = pid(req, "body");
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  const item = caseStore.updateScenarioStep(projectId, req.params.stepId, req.body || {});
  if (!item) { res.status(404).json({ error: "not found" }); return; }
  res.json(item);
});
router.delete("/steps/:stepId", (req, res) => {
  const projectId = pid(req);
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  if (!caseStore.removeScenarioStep(projectId, req.params.stepId)) { res.status(404).json({ error: "not found" }); return; }
  res.json({ ok: true });
});

// ── 单接口用例 ──
router.get("/interface-cases", (req, res) => { const items = caseStore.listInterfaceCases(String(req.query.projectId || "")); res.json({ items, total: items.length }); });
router.get("/interface-cases/:id", (req, res) => {
  const projectId = pid(req);
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  const item = caseStore.getInterfaceCase(projectId, req.params.id);
  if (!item) { res.status(404).json({ error: "not found" }); return; }
  res.json(item);
});
router.post("/interface-cases", (req, res) => {
  const projectId = pid(req, "body");
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  try {
    res.status(201).json(caseStore.createInterfaceCase(projectId, req.body || {}));
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "创建单接口用例失败" });
  }
});
router.delete("/interface-cases/:id", (req, res) => {
  const projectId = pid(req);
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  if (!caseStore.removeInterfaceCase(projectId, req.params.id)) { res.status(404).json({ error: "not found" }); return; }
  res.json({ ok: true });
});
router.get("/interface-cases/:id/steps", (req, res) => {
  const projectId = pid(req);
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  res.json({ items: caseStore.listInterfaceSteps(projectId, req.params.id) });
});
router.post("/interface-cases/:id/steps", (req, res) => {
  const projectId = pid(req, "body");
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  try {
    res.status(201).json(caseStore.addInterfaceStep(projectId, req.params.id, req.body.role || "main", req.body.interfaceData || "{}", req.body.originInterfaceId || ""));
  } catch (err: any) { res.status(400).json({ error: err.message || "添加步骤失败" }); }
});
router.put("/interface-steps/:stepId", (req, res) => {
  const projectId = pid(req, "body");
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  const item = caseStore.updateInterfaceStep(projectId, req.params.stepId, req.body || {});
  if (!item) { res.status(404).json({ error: "not found" }); return; }
  res.json(item);
});
router.delete("/interface-steps/:stepId", (req, res) => {
  const projectId = pid(req);
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  if (!caseStore.removeInterfaceStep(projectId, req.params.stepId)) { res.status(404).json({ error: "not found" }); return; }
  res.json({ ok: true });
});

// 所有步骤（供同步配置页选择）
router.get("/steps", (req, res) => {
  const pid = String(req.query.projectId || "");
  const map = (r: Record<string, any>) => ({
    id: (r as any).id || "", projectId: r.project_id || "", parentId: r.parentId || "",
    name: r.name || "", interfaceData: (() => { try { return typeof r.interface_data === "string" ? JSON.parse(r.interface_data) : r.interface_data; } catch { return {}; } })(),
  });
  const scenarioWithId = (getDb().prepare("SELECT id, testcase_id AS parentId, name, interface_data, project_id FROM api_testcase_steps WHERE project_id=?").all(pid) as Record<string, any>[]).map(map);
  // 单接口用例步骤表无 name 列，SELECT 不查该字段（map 里 name 兜底空串）
  const interfaceWithId = (getDb().prepare("SELECT id, case_id AS parentId, interface_data, project_id FROM api_interface_case_steps WHERE project_id=?").all(pid) as Record<string, any>[]).map(map);
  res.json({ items: [...scenarioWithId, ...interfaceWithId] });
});

// ── 同步配置 ──
router.use("/sync-configs", crudRouter("api_sync_configs"));
router.post("/sync", (req, res) => {
  try {
    const projectId = String(req.body.projectId || "");
    if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
    const stepId = String(req.body.stepId || "");
    const interfaceId = String(req.body.interfaceId || "");
    const fields = Array.isArray(req.body.fields) ? req.body.fields : [];
    const result = caseStore.syncStep(projectId, stepId, interfaceId, fields);
    if (!result) { res.status(404).json({ error: "步骤不存在" }); return; }
    res.json(result);
  } catch (err: any) { res.status(400).json({ error: err.message || "同步失败" }); }
});

// ── 测试任务 ──
router.get("/task-suites", (req, res) => { const items = taskStore.listSuites(String(req.query.projectId || "")); res.json({ items, total: items.length }); });
router.post("/task-suites", (req, res) => {
  const projectId = pid(req, "body");
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  res.status(201).json(taskStore.createSuite(projectId, req.body || {}));
});
router.get("/task-suites/:id/cases", (req, res) => {
  const projectId = pid(req);
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  res.json({ items: taskStore.listSuiteCases(projectId, req.params.id) });
});
router.post("/task-suites/:id/cases", (req, res) => {
  const projectId = pid(req, "body");
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  res.status(201).json({ id: taskStore.addSuiteCase(projectId, req.params.id, req.body.caseType || "scenario", String(req.body.caseId || "")) });
});
router.delete("/task-suites/:id/cases/:caseId", (req, res) => {
  const projectId = pid(req);
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  if (!taskStore.removeSuiteCase(projectId, req.params.id, req.params.caseId)) { res.status(404).json({ error: "not found" }); return; }
  res.json({ ok: true });
});
router.post("/task-suites/:id/run", async (req, res) => {
  const projectId = pid(req, "body");
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  try {
    const result = await taskStore.runSuite(projectId, req.params.id, String(req.body.environmentId || ""));
    res.json(result);
  } catch (err: any) { res.status(400).json({ error: err.message || "执行失败" }); }
});
router.delete("/task-suites/:id", (req, res) => {
  const projectId = pid(req);
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  if (!taskStore.removeSuite(projectId, req.params.id)) { res.status(404).json({ error: "not found" }); return; }
  res.json({ ok: true });
});

// ── 报告 ──
router.get("/reports", (req, res) => { const items = taskStore.listReports(String(req.query.projectId || "")); res.json({ items, total: items.length }); });
router.get("/reports/:id", (req, res) => {
  const projectId = pid(req);
  if (!projectId) { res.status(400).json({ error: "projectId 必填" }); return; }
  const item = taskStore.getReport(projectId, req.params.id);
  if (!item) { res.status(404).json({ error: "not found" }); return; }
  res.json(item);
});

export default router;
