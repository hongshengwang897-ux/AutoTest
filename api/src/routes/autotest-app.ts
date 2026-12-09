/**
 * APP 自动化 — 设备 / 应用 / 模块 / 用例 / 步骤 / 执行 路由
 *
 * 分层对齐 UI 自动化（autotest-ui.ts）：
 * - 装配/校验逻辑在 autotest-app-store.ts（纯函数，可单测）
 * - Appium 执行在 autotest-app-runner.ts
 * - 本文件只保留薄 handler，按实体拆 5 个子路由工厂
 */
import { Router } from "express";
import type { DatabaseSync } from "node:sqlite";
import { getDb } from "../data/db.js";
import { createEntityStore } from "./autotest-api-store.js";
import { runAppCase } from "./autotest-app-runner.js";
import {
  normalizeStepDraft, rejectIfInvalidSteps, testcaseApi, upsertAppTestcase,
  filterTestcaseRows, executionApi,
} from "./autotest-app-store.js";
import appExploreRouter from "./autotest-app-explore.js";

type Row = Record<string, any>;
type Pid = (req: any) => string;

const makePid: () => Pid = () => (req) => String(req.query.projectId || req.body?.projectId || "");

/** 必填 projectId 校验；缺失时写 400 并返回 true */
function needProjectId(res: any, projectId: string): boolean {
  if (!projectId) {
    res.status(400).json({ error: "projectId 必填" });
    return true;
  }
  return false;
}

/** 资源不存在时写 404（返回 true 表示已响应）；调用方需先自行判空再做类型收窄 */
function notFound(res: any): boolean {
  res.status(404).json({ error: "not found" });
  return true;
}

// ── 设备 ──
// FIX-C14-REFACTOR：deviceRoutes 原先把全部处理器内联（圈复杂度 51，超出阈值 5 倍），
// 拆分为顶层具名处理器 + 校验辅助函数，路由注册只做挂载。
/** 设备入参校验：udid 同项目唯一（excludeId 用于编辑排除自身）、appiumServer 必须为 http(s) URL */
function validateDevicePayload(db: DatabaseSync, projectId: string, body: Row, excludeId?: string): string | null {
  const udid = String(body.udid ?? "").trim();
  if (udid) {
    const dup = excludeId === undefined
      ? db.prepare("SELECT id FROM app_devices WHERE project_id=? AND udid=?").get(projectId, udid)
      : db.prepare("SELECT id FROM app_devices WHERE project_id=? AND udid=? AND id<>?").get(projectId, udid, excludeId);
    if (dup) return "该设备 UDID 已登记";
  }
  const appiumServer = String(body.appiumServer ?? body.appium_server ?? "").trim();
  if (appiumServer && !/^https?:\/\//i.test(appiumServer)) return "Appium 地址必须以 http(s):// 开头";
  return null;
}

function listDevicesHandler(devices: ReturnType<typeof createEntityStore>, pid: Pid) {
  return (req: any, res: any) => {
    const { items, total } = devices.list(pid(req));
    res.json({ items, total });
  };
}

function getDeviceHandler(devices: ReturnType<typeof createEntityStore>, pid: Pid) {
  return (req: any, res: any) => {
    const projectId = pid(req);
    if (needProjectId(res, projectId)) return;
    const item = devices.get(projectId, req.params.id);
    if (!item) return void notFound(res);
    res.json(item);
  };
}

function createDeviceHandler(db: DatabaseSync, devices: ReturnType<typeof createEntityStore>, pid: Pid) {
  return (req: any, res: any) => {
    const projectId = pid(req);
    if (needProjectId(res, projectId)) return;
    const b = req.body || {};
    // FIX-C14: 同项目同 udid 不允许重复登记（否则 Appium 按 udid 定位会打到同一台设备/互相干扰）
    const invalid = validateDevicePayload(db, projectId, b);
    if (invalid) { res.status(400).json({ error: invalid }); return; }
    res.status(201).json(devices.create({
      projectId,
      name: b.name || "未命名设备",
      udid: b.udid || "",
      platform: b.platform || "Android",
      deviceName: b.deviceName ?? b.device_name, osVersion: b.osVersion ?? b.os_version,
      deviceType: b.deviceType ?? b.device_type ?? "emulator",
      screenWidth: Number(b.screenWidth || b.screen_width) || 0,
      screenHeight: Number(b.screenHeight || b.screen_height) || 0,
      appiumPort: Number(b.appiumPort || b.appium_port) || 4723,
      appiumServer: b.appiumServer || b.appium_server || "",
      isOnline: b.isOnline ?? false,
      remark: b.remark || "",
    }));
  };
}

function updateDeviceHandler(db: DatabaseSync, devices: ReturnType<typeof createEntityStore>, pid: Pid) {
  return (req: any, res: any) => {
    const projectId = pid(req);
    if (needProjectId(res, projectId)) return;
    const b = req.body || {};
    // FIX-C14: 编辑同样校验（排除自身），避免通过编辑绕过 POST 的唯一性/格式约束
    const invalid = validateDevicePayload(db, projectId, b, req.params.id);
    if (invalid) { res.status(400).json({ error: invalid }); return; }
    const item = devices.update(projectId, req.params.id, {
      name: b.name, udid: b.udid, platform: b.platform,
      deviceName: b.deviceName ?? b.device_name, osVersion: b.osVersion ?? b.os_version,
      deviceType: b.deviceType ?? b.device_type,
      screenWidth: b.screenWidth ?? b.screen_width, screenHeight: b.screenHeight ?? b.screen_height,
      appiumPort: b.appiumPort ?? b.appium_port, appiumServer: b.appiumServer ?? b.appium_server,
      isOnline: b.isOnline, remark: b.remark,
    });
    if (!item) return void notFound(res);
    res.json(item);
  };
}

function deleteDeviceHandler(devices: ReturnType<typeof createEntityStore>, pid: Pid) {
  return (req: any, res: any) => {
    const projectId = pid(req);
    if (needProjectId(res, projectId)) return;
    if (!devices.remove(projectId, req.params.id)) return void notFound(res);
    res.json({ ok: true });
  };
}

function deviceRoutes(db: DatabaseSync, pid: Pid): Router {
  const router = Router();
  const devices = createEntityStore(db, "app_devices");
  router.get("/devices", listDevicesHandler(devices, pid));
  router.get("/devices/:id", getDeviceHandler(devices, pid));
  router.post("/devices", createDeviceHandler(db, devices, pid));
  router.put("/devices/:id", updateDeviceHandler(db, devices, pid));
  router.delete("/devices/:id", deleteDeviceHandler(devices, pid));
  return router;
}

// ── 应用 ──
function appRoutes(db: DatabaseSync, pid: Pid): Router {
  const router = Router();
  const apps = createEntityStore(db, "app_apps");

  router.get("/apps", (req, res) => {
    const { items, total } = apps.list(pid(req));
    res.json({ items, total });
  });
  router.get("/apps/:id", (req, res) => {
    const projectId = pid(req);
    if (needProjectId(res, projectId)) return;
    const item = apps.get(projectId, req.params.id);
    if (!item) return void notFound(res);
    res.json(item);
  });
  router.post("/apps", (req, res) => {
    const projectId = pid(req);
    if (needProjectId(res, projectId)) return;
    const b = req.body || {};
    const packageName = String(b.packageName || b.package_name || "").trim();
    if (!packageName) {
      res.status(400).json({ error: "包名不能为空" });
      return;
    }
    res.status(201).json(apps.create({
      projectId,
      name: b.name || "未命名应用",
      packageName,
      platform: b.platform || "Android",
      version: b.version || "",
      appPath: b.appPath || b.app_path || "",
      activityName: b.activityName || b.activity_name || "",
      isActive: b.isActive ?? true,
      remark: b.remark || "",
    }));
  });
  router.put("/apps/:id", (req, res) => {
    const projectId = pid(req);
    if (needProjectId(res, projectId)) return;
    const b = req.body || {};
    const item = apps.update(projectId, req.params.id, {
      name: b.name, packageName: b.packageName ?? b.package_name, platform: b.platform,
      version: b.version, appPath: b.appPath ?? b.app_path,
      activityName: b.activityName ?? b.activity_name, isActive: b.isActive, remark: b.remark,
    });
    if (!item) return void notFound(res);
    res.json(item);
  });
  router.delete("/apps/:id", (req, res) => {
    const projectId = pid(req);
    if (needProjectId(res, projectId)) return;
    if (!apps.remove(projectId, req.params.id)) return void notFound(res);
    res.json({ ok: true });
  });
  return router;
}

// ── 模块树 ──
function moduleRoutes(db: DatabaseSync, pid: Pid): Router {
  const router = Router();
  const modules = createEntityStore(db, "app_modules");
  const parentLevel = (parentId: string, projectId: string): number => {
    if (!parentId) return 1;
    const parent = db.prepare("SELECT level FROM app_modules WHERE id=? AND project_id=?").get(parentId, projectId) as Row | undefined;
    return parent ? Number(parent.level) + 1 : 1;
  };

  router.get("/modules", (req, res) => {
    const { items, total } = modules.list(pid(req));
    res.json({ items, total });
  });
  router.post("/modules", (req, res) => {
    const projectId = pid(req);
    if (needProjectId(res, projectId)) return;
    const b = req.body || {};
    const parentId = String(b.parentId || b.parent_id || "");
    res.status(201).json(modules.create({
      projectId,
      appId: b.appId || b.app_id || "",
      name: b.name || "未命名模块",
      parentId,
      level: parentLevel(parentId, projectId),
      sortOrder: Number(b.sortOrder || b.sort_order) || 0,
    }));
  });
  router.get("/modules/:id", (req, res) => {
    const projectId = pid(req);
    if (needProjectId(res, projectId)) return;
    const item = modules.get(projectId, req.params.id);
    if (!item) return void notFound(res);
    res.json(item);
  });
  router.put("/modules/:id", (req, res) => {
    const projectId = pid(req);
    if (needProjectId(res, projectId)) return;
    const b = req.body || {};
    const existing = db.prepare("SELECT * FROM app_modules WHERE id=? AND project_id=?").get(req.params.id, projectId) as Row | undefined;
    if (!existing) return void notFound(res);
    const parentId = String(b.parentId ?? b.parent_id ?? existing.parent_id);
    if (parentId === String(req.params.id)) {
      res.status(400).json({ error: "父模块不能是自己" });
      return;
    }
    // FIX-C9: 新 parentId 不能是自己的子孙——沿 parentId 向上遍历父链，遇到自己即成环（会导致模块树/过滤挂死）
    let cursor = parentId;
    const seen = new Set<string>();
    while (cursor && !seen.has(cursor)) {
      if (cursor === String(req.params.id)) {
        res.status(400).json({ error: "不能把模块挂到自己的子孙节点下" });
        return;
      }
      seen.add(cursor);
      const parentRow = db.prepare("SELECT parent_id FROM app_modules WHERE id=? AND project_id=?").get(cursor, projectId) as Row | undefined;
      cursor = parentRow ? String(parentRow.parent_id || "") : "";
    }
    const item = modules.update(pid(req), req.params.id, {
      name: b.name, appId: b.appId ?? b.app_id, parentId,
      level: parentLevel(parentId, projectId),
      sortOrder: b.sortOrder ?? b.sort_order,
    });
    if (!item) return void notFound(res);
    res.json(item);
  });
  router.delete("/modules/:id", (req, res) => {
    const projectId = pid(req);
    if (needProjectId(res, projectId)) return;
    const id = req.params.id;
    const childCount = (db.prepare("SELECT COUNT(*) AS n FROM app_modules WHERE parent_id=? AND project_id=?").get(id, projectId) as { n: number }).n;
    if (childCount > 0) {
      res.status(400).json({ error: "请先删除子模块" });
      return;
    }
    const caseCount = (db.prepare("SELECT COUNT(*) AS n FROM app_testcases WHERE module_id=? AND project_id=?").get(id, projectId) as { n: number }).n;
    if (caseCount > 0) {
      res.status(400).json({ error: `该模块下有 ${caseCount} 条用例，请先移动或删除` });
      return;
    }
    if (!modules.remove(pid(req), id)) return void notFound(res);
    res.json({ ok: true });
  });
  return router;
}

// ── 用例 + 步骤 ──
function testcaseRoutes(db: DatabaseSync, pid: Pid): Router {
  const router = Router();

  router.get("/testcases", (req, res) => {
    const projectId = pid(req);
    const rows = db.prepare("SELECT * FROM app_testcases WHERE project_id=? ORDER BY created_at DESC").all(projectId) as Row[];
    const filtered = filterTestcaseRows(db, rows, req.query as Row);
    res.json({ items: filtered.map((r) => testcaseApi(db, r)), total: filtered.length });
  });

  router.get("/testcases/:id", (req, res) => {
    const projectId = pid(req);
    if (needProjectId(res, projectId)) return;
    if (needProjectId(res, projectId)) return;
    const row = db.prepare("SELECT * FROM app_testcases WHERE id=? AND project_id=?").get(req.params.id, projectId) as Row | undefined;
    if (!row) return void notFound(res);
    res.json(testcaseApi(db, row));
  });

  router.post("/testcases", (req, res) => {
    const projectId = pid(req);
    if (needProjectId(res, projectId)) return;
    const body = req.body || {};
    const draftSteps = (Array.isArray(body.steps) ? body.steps : []).map(normalizeStepDraft);
    if (rejectIfInvalidSteps(res, draftSteps)) return;
    res.status(201).json(upsertAppTestcase(db, projectId, body));
  });

  router.put("/testcases/:id", (req, res) => {
    const projectId = pid(req);
    if (needProjectId(res, projectId)) return;
    const row = db.prepare("SELECT * FROM app_testcases WHERE id=? AND project_id=?").get(req.params.id, projectId) as Row | undefined;
    if (!row) return void notFound(res);
    const body = req.body || {};
    if (Array.isArray(body.steps)) {
      if (rejectIfInvalidSteps(res, body.steps.map(normalizeStepDraft))) return;
    }
    res.json(upsertAppTestcase(db, String(row.project_id), body, String(row.id)));
  });

  router.delete("/testcases/:id", (req, res) => {
    const projectId = pid(req);
    if (needProjectId(res, projectId)) return;
    db.prepare("DELETE FROM app_case_steps WHERE testcase_id=? AND project_id=?").run(req.params.id, projectId);
    const changes = db.prepare("DELETE FROM app_testcases WHERE id=? AND project_id=?").run(req.params.id, projectId).changes;
    if (!changes) return void notFound(res);
    res.json({ ok: true });
  });
  return router;
}

// ── 执行 ──
function executionRoutes(db: DatabaseSync, pid: Pid): Router {
  const router = Router();

  router.post("/testcases/:id/run", async (req, res) => {
    try {
      const projectId = pid(req);
      if (needProjectId(res, projectId)) return;
      const b = req.body || {};
      const deviceId = String(b.deviceId || b.device_id || "");
      if (!deviceId) {
        res.status(400).json({ error: "请选择执行设备" });
        return;
      }
      const row = db.prepare("SELECT * FROM app_testcases WHERE id=? AND project_id=?").get(req.params.id, projectId) as Row | undefined;
      if (!row) return void notFound(res);
      const result = await runAppCase(db, projectId, String(row.id), {
        deviceId,
        appId: String(b.appId || b.app_id || row.app_id || ""),
        executor: b.executor || "system",
        triggerType: b.triggerType || b.trigger_type || "manual",
        dryRun: b.dryRun === true,
      });
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || "执行失败" });
    }
  });

  router.post("/batch-run", async (req, res) => {
    try {
      const projectId = pid(req);
      if (needProjectId(res, projectId)) return;
      const b = req.body || {};
      const ids: string[] = Array.isArray(b.testcaseIds) ? b.testcaseIds.map(String) : [];
      const deviceId = String(b.deviceId || b.device_id || "");
      if (!ids.length) {
        res.status(400).json({ error: "请选择要执行的用例" });
        return;
      }
      if (!deviceId) {
        res.status(400).json({ error: "请选择执行设备" });
        return;
      }
      const batchId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      let passed = 0;
      let failed = 0;
      let skipped = 0;
      const results: Row[] = [];
      for (const id of ids) {
        const r = await runAppCase(db, projectId, id, {
          deviceId, appId: String(b.appId || b.app_id || ""),
          executor: b.executor || "system", triggerType: "batch", batchId,
          dryRun: b.dryRun === true,
        });
        results.push(r);
        // FIX-C8: dry-run 记录 status=skipped，单独计数，不计入失败/通过
        if (String(r.status) === "success") passed++;
        else if (String(r.status) === "skipped") skipped++;
        else failed++;
      }
      res.json({ batchId, total: ids.length, passed, failed, skipped, results });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || "批量执行失败" });
    }
  });

  router.get("/executions", (req, res) => {
    const projectId = pid(req);
    if (needProjectId(res, projectId)) return;
    const testcaseId = String(req.query.testcaseId || "");
    let rows = db.prepare("SELECT * FROM app_executions WHERE project_id=? ORDER BY created_at DESC").all(projectId) as Row[];
    if (testcaseId) rows = rows.filter((r) => String(r.test_case_id) === testcaseId);
    res.json({ items: rows.map(executionApi), total: rows.length });
  });

  router.get("/executions/:id", (req, res) => {
    const projectId = pid(req);
    if (needProjectId(res, projectId)) return;
    const row = db.prepare("SELECT * FROM app_executions WHERE id=? AND project_id=?").get(req.params.id, projectId) as Row | undefined;
    if (!row) return void notFound(res);
    res.json(executionApi(row));
  });
  return router;
}

/** APP 自动化路由入口：组装 5 个子路由工厂 */
export function createAppAutomationRouter(): Router {
  const db = getDb();
  const pid = makePid();
  const router = Router();
  router.use("/explore", appExploreRouter);
  router.use(deviceRoutes(db, pid));
  router.use(appRoutes(db, pid));
  router.use(moduleRoutes(db, pid));
  router.use(testcaseRoutes(db, pid));
  router.use(executionRoutes(db, pid));
  return router;
}

export default createAppAutomationRouter;
