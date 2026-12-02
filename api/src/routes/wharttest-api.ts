import { Router } from "express";
import { all } from "../data/db.js";
import { crudRouter } from "./wharttest-entities.js";
import { resolveEnvVariables, detectEnvCycle } from "./wharttest-env-resolve.js";

const router = Router();

// 8 类实体通用 CRUD
router.use("/modules", crudRouter("api_modules"));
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

export default router;
