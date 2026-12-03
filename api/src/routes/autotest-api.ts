import { Router } from "express";
import { all, getDb } from "../data/db.js";
import { crudRouter } from "./autotest-entities.js";
import { resolveEnvVariables, detectEnvCycle } from "./autotest-env-resolve.js";
import { createCaseStore } from "./autotest-cases.js";
import { createTaskStore } from "./autotest-tasks.js";
import apiDocRouter from "./autotest-api-doc.js";
import interfaceRunRouter from "./autotest-interface-run.js";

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

// ── 场景用例 ──
router.get("/testcases", (req, res) => res.json({ items: caseStore.listScenarios(String(req.query.projectId || "")) }));
router.get("/testcases/:id", (req, res) => {
  const item = caseStore.getScenario(String(req.query.projectId || ""), req.params.id);
  if (!item) { res.status(404).json({ error: "not found" }); return; }
  res.json(item);
});
router.post("/testcases", (req, res) => res.status(201).json(caseStore.createScenario(String(req.body.projectId || ""), req.body || {})));
router.put("/testcases/:id", (req, res) => {
  const item = caseStore.updateScenario(String(req.body.projectId || ""), req.params.id, req.body || {});
  if (!item) { res.status(404).json({ error: "not found" }); return; }
  res.json(item);
});
router.delete("/testcases/:id", (req, res) => {
  if (!caseStore.removeScenario(String(req.query.projectId || ""), req.params.id)) { res.status(404).json({ error: "not found" }); return; }
  res.json({ ok: true });
});
router.get("/testcases/:id/steps", (req, res) => res.json({ items: caseStore.listScenarioSteps(String(req.query.projectId || ""), req.params.id) }));
router.post("/testcases/:id/steps", (req, res) => res.status(201).json(caseStore.addScenarioStep(String(req.body.projectId || ""), req.params.id, req.body.name || "步骤", req.body.interfaceData || {}, req.body.originInterfaceId || "")));
router.put("/steps/:stepId", (req, res) => {
  const item = caseStore.updateScenarioStep(String(req.body.projectId || ""), req.params.stepId, req.body || {});
  if (!item) { res.status(404).json({ error: "not found" }); return; }
  res.json(item);
});
router.delete("/steps/:stepId", (req, res) => {
  if (!caseStore.removeScenarioStep(String(req.query.projectId || ""), req.params.stepId)) { res.status(404).json({ error: "not found" }); return; }
  res.json({ ok: true });
});

// ── 单接口用例 ──
router.get("/interface-cases", (req, res) => res.json({ items: caseStore.listInterfaceCases(String(req.query.projectId || "")) }));
router.get("/interface-cases/:id", (req, res) => {
  const item = caseStore.getInterfaceCase(String(req.query.projectId || ""), req.params.id);
  if (!item) { res.status(404).json({ error: "not found" }); return; }
  res.json(item);
});
router.post("/interface-cases", (req, res) => res.status(201).json(caseStore.createInterfaceCase(String(req.body.projectId || ""), req.body || {})));
router.delete("/interface-cases/:id", (req, res) => {
  if (!caseStore.removeInterfaceCase(String(req.query.projectId || ""), req.params.id)) { res.status(404).json({ error: "not found" }); return; }
  res.json({ ok: true });
});
router.get("/interface-cases/:id/steps", (req, res) => res.json({ items: caseStore.listInterfaceSteps(String(req.query.projectId || ""), req.params.id) }));
router.post("/interface-cases/:id/steps", (req, res) => {
  try {
    res.status(201).json(caseStore.addInterfaceStep(String(req.body.projectId || ""), req.params.id, req.body.role || "main", req.body.interfaceData || "{}", req.body.originInterfaceId || ""));
  } catch (err: any) { res.status(400).json({ error: err.message || "添加步骤失败" }); }
});
router.put("/interface-steps/:stepId", (req, res) => res.json(caseStore.updateInterfaceStep(String(req.body.projectId || ""), req.params.stepId, req.body || {})));
router.delete("/interface-steps/:stepId", (req, res) => {
  if (!caseStore.removeInterfaceStep(String(req.query.projectId || ""), req.params.stepId)) { res.status(404).json({ error: "not found" }); return; }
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
    const result = caseStore.syncStep(String(req.body.projectId || ""), String(req.body.stepId || ""), Array.isArray(req.body.fields) ? req.body.fields : []);
    if (!result) { res.status(404).json({ error: "步骤不存在" }); return; }
    res.json(result);
  } catch (err: any) { res.status(400).json({ error: err.message || "同步失败" }); }
});

// ── 测试任务 ──
router.get("/task-suites", (req, res) => res.json({ items: taskStore.listSuites(String(req.query.projectId || "")) }));
router.post("/task-suites", (req, res) => res.status(201).json(taskStore.createSuite(String(req.body.projectId || ""), req.body || {})));
router.get("/task-suites/:id/cases", (req, res) => res.json({ items: taskStore.listSuiteCases(String(req.query.projectId || ""), req.params.id) }));
router.post("/task-suites/:id/cases", (req, res) => res.status(201).json({ id: taskStore.addSuiteCase(String(req.body.projectId || ""), req.params.id, req.body.caseType || "scenario", String(req.body.caseId || "")) }));
router.post("/task-suites/:id/run", async (req, res) => {
  try {
    const result = await taskStore.runSuite(String(req.body.projectId || ""), req.params.id, String(req.body.environmentId || ""));
    res.json(result);
  } catch (err: any) { res.status(400).json({ error: err.message || "执行失败" }); }
});
router.delete("/task-suites/:id", (req, res) => {
  const projectId = String(req.query.projectId || req.body?.projectId || "");
  if (!taskStore.removeSuite(projectId, req.params.id)) { res.status(404).json({ error: "not found" }); return; }
  res.json({ ok: true });
});

// ── 报告 ──
router.get("/reports", (req, res) => res.json({ items: taskStore.listReports(String(req.query.projectId || "")) }));
router.get("/reports/:id", (req, res) => {
  const item = taskStore.getReport(String(req.query.projectId || ""), req.params.id);
  if (!item) { res.status(404).json({ error: "not found" }); return; }
  res.json(item);
});

export default router;
