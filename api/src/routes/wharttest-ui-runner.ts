/**
 * WHartTest UI 自动化 — runner 纯函数 + 运行装配逻辑
 *
 * pickActuator / redactEnvSnapshot / availableSlots 为纯函数，便于单测。
 * runUiCase 负责把用例 → 页面步骤 → 步骤明细装配成一条 ui_executions 记录。
 * 真实浏览器执行引擎接入留待 SP5+，当前为「结构装配 + 记录层」（dry-run）。
 */
import type { DatabaseSync } from "node:sqlite";
import { createEntityStore } from "./wharttest-api-store.js";
import { now } from "../data/db-util.js";

/** 执行机能力形状（与前端 Actuator 一致，camelCase） */
export interface ActuatorLike {
  supportedBrowsers?: string[];
  defaultBrowser?: string;
  supportsHeaded?: boolean;
  supportsHeadless?: boolean;
  maxSlots?: number;
  busySlots?: number;
  isOpen?: boolean;
  labels?: string[];
}

export interface PickOptions {
  browser?: string;
  headless?: boolean;
  labels?: string[];
}

/** 可用并发槽位 = max - busy，下限 0 */
export function availableSlots(a: { maxSlots?: number; busySlots?: number }): number {
  return Math.max(0, Number(a.maxSlots ?? 0) - Number(a.busySlots ?? 0));
}

/**
 * 按浏览器 / headless / labels / 空闲槽位 / 开放状态挑选一台执行机。
 * 不传 browser 时回退到执行机的 defaultBrowser；无匹配返回 null。
 */
export function pickActuator<T extends ActuatorLike>(actuators: T[], opts: PickOptions = {}): T | null {
  for (const a of actuators) {
    if (a.isOpen !== true) continue;
    const browsers = Array.isArray(a.supportedBrowsers) ? a.supportedBrowsers : [];
    const targetBrowser = opts.browser || a.defaultBrowser || "";
    if (!targetBrowser || !browsers.includes(targetBrowser)) continue;
    if (opts.headless === true && a.supportsHeadless !== true) continue;
    if (opts.headless === false && a.supportsHeaded !== true) continue;
    const wantLabels = opts.labels || [];
    const owned = Array.isArray(a.labels) ? a.labels : [];
    if (!wantLabels.every((l) => owned.includes(l))) continue;
    if (availableSlots(a) <= 0) continue;
    return a;
  }
  return null;
}

const SECRET_KEY = /password|token|secret/i;

/** 深拷贝并脱敏：mysql_config.password 与 extra_config 中敏感 key 的值 → "***" */
export function redactEnvSnapshot<T>(env: T): T {
  const clone: any = JSON.parse(JSON.stringify(env ?? {}));
  for (const k of ["mysql_config", "mysqlConfig"]) {
    const cfg = clone[k];
    if (cfg && typeof cfg === "object" && !Array.isArray(cfg) && "password" in cfg) {
      cfg.password = "***";
    }
  }
  for (const k of ["extra_config", "extraConfig"]) {
    const cfg = clone[k];
    if (cfg && typeof cfg === "object" && !Array.isArray(cfg)) {
      for (const key of Object.keys(cfg)) {
        if (SECRET_KEY.test(key)) cfg[key] = "***";
      }
    }
  }
  return clone as T;
}

export interface StepResult {
  stepId: string;
  name: string;
  stepType: number;
  status: "success" | "failed" | "error" | "skipped";
  message: string;
  duration: number;
}

export interface TraceStep {
  stepId: string;
  name: string;
  startedAt: string;
  endedAt: string;
}

/**
 * 把用例的所有步骤装配为一条 ui_executions 记录（dry-run）。
 *
 * 步骤状态规则（无真实浏览器）：
 * - stepType 0（元素操作）→ success，message 'dry-run'
 * - stepType 1（断言）→ skipped（无真实 DOM 无法断言），不计入失败
 * - 其它类型（SQL/变量/条件/Python）→ success，message 'dry-run'
 * 整体 status = 2（成功）。
 */
export function runUiCase(
  db: DatabaseSync,
  projectId: string,
  testCaseId: string,
  opts: { batchId?: string; executor?: string; envConfig?: unknown; triggerType?: string } = {},
): Record<string, any> {
  const execStore = createEntityStore(db, "ui_executions");
  const caseSteps = db
    .prepare("SELECT * FROM ui_case_step_details WHERE test_case_id=? AND project_id=? ORDER BY case_sort")
    .all(testCaseId, projectId) as Record<string, any>[];

  const stepResults: StepResult[] = [];
  const traceSteps: TraceStep[] = [];
  const logLines: string[] = [];
  let failedCount = 0;

  for (const cs of caseSteps) {
    const pageStepId = String(cs.page_step_id || "");
    const details = db
      .prepare("SELECT * FROM ui_page_step_details WHERE page_step_id=? ORDER BY step_sort")
      .all(pageStepId) as Record<string, any>[];
    for (const d of details) {
      const stepId = String(d.id);
      const name = String(d.description || d.ope_key || `步骤 ${d.step_sort}`);
      const stepType = Number(d.step_type ?? 0);
      const startedAt = now();
      let status: StepResult["status"] = "success";
      let message = "dry-run";
      if (stepType === 1) {
        status = "skipped";
        message = "断言跳过（无真实 DOM）";
      }
      const endedAt = now();
      stepResults.push({ stepId, name, stepType, status, message, duration: 0 });
      traceSteps.push({ stepId, name, startedAt, endedAt });
      logLines.push(`[${startedAt}] ${name} (type=${stepType}) -> ${status}: ${message}`);
      const statusStr: string = status;
      if (statusStr === "failed" || statusStr === "error") failedCount += 1;
    }
  }

  const startTime = now();
  const execution = execStore.create({
    projectId,
    batchId: opts.batchId || "",
    testCaseId,
    executor: opts.executor || "system",
    status: 2, // 终态：成功（dry-run）
    triggerType: opts.triggerType || "manual",
    environment: JSON.stringify(redactEnvSnapshot(opts.envConfig ?? {})),
    stepResults: JSON.stringify(stepResults),
    traceData: JSON.stringify({ steps: traceSteps }),
    log: logLines.join("\n"),
    errorMessage: "",
    startTime,
    endTime: now(),
    duration: 0,
  });
  return { ...execution, failedCount, totalSteps: stepResults.length };
}
