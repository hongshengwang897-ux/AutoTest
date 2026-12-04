/**
 * AutoTest UI 自动化 — runner 纯函数
 *
 * pickActuator / redactEnvSnapshot / availableSlots 为纯函数，便于单测。
 * 真实执行链路见 autotest-ui-executor.ts（Playwright 驱动）。
 */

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
