import express from "express";
import type { Server } from "node:http";
import cors from "cors";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
// 初始化 SQLite 数据库（导入即触发建表 + 播种）
import "./data/db.js";
import { closeDb, getDb } from "./data/db.js";
import {
  openPage,
  scanPageElements,
  receiveReport,
  closePage,
  getSession,
  getSessionElements,
  closeAllSessions as closeAllAutoDetectSessions,
} from "./browser.js";
import type { DetectedElement } from "./types.js";

// Route modules
import casesRouter from "./routes/cases.js";
import executionsRouter from "./routes/executions.js";
import reportsRouter from "./routes/reports.js";
import elementsRouter from "./routes/elements.js";
import environmentsRouter from "./routes/environments.js";
import schedulesRouter from "./routes/schedules.js";
import alertsRouter from "./routes/alerts.js";
import statsRouter from "./routes/stats.js";
import settingsRouter from "./routes/settings.js";
import recorderRouter from "./routes/recorder.js";
import authStatesRouter from "./routes/auth-states.js";
import modulesRouter from "./routes/modules.js";
import projectsRouter from "./routes/projects.js";
import autotestApiRouter from "./routes/autotest-api.js";
import autotestUiRouter from "./routes/autotest-ui.js";
import { createAppAutomationRouter } from "./routes/autotest-app.js";
import aiRouter from "./routes/ai.js";
import { createTaskCenterRouter } from "./routes/task-center.js";
import { createTestcaseCenterRouter } from "./routes/testcase-center.js";
import apiTestsRouter from "./routes/api-tests.js";
import performanceTestsRouter from "./routes/performance-tests.js";
import { markInterruptedExecutions } from "./case-execution.js";
import { markInterruptedPerformanceRuns } from "./performance-runner.js";
import { initializeScheduler, shutdownScheduler } from "./scheduler.js";
import { initializeTaskCenterScheduler, shutdownTaskCenterScheduler } from "./task-center-scheduler.js";
import { registerOpenApiDocs } from "./openapi.js";
import { closeAllSessions as closeAllRecordingSessions } from "./recorder.js";
import { createRequirementRouter } from "./routes/requirement-review.js";
import { createKnowledgeRouter } from "./routes/knowledge.js";
import { createMcpRouter } from "./routes/mcp.js";
import { createSkillsRouter } from "./routes/skills.js";

const app = express();
const PORT = parseInt(process.env.PORT || "3001", 10);

// 凭据类接口（登录态）只允许来自前端开发/预览地址或同源请求，避免任意网站跨域读取 cookie。
// 本机无 Origin 的请求（curl / vite proxy / 管理脚本）同样放行。
const allowedOrigins = new Set((process.env.AUTOTEST_ALLOWED_ORIGINS ||
  "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173,http://172.16.18.40:5173,http://172.16.18.40:4173,http://172.16.18.40:5174,http://172.16.18.40:5174")
  .split(",").map((item) => item.trim()).filter(Boolean));

const FRONTEND_DEV_PORTS = new Set(["5173", "5174", "4173", "4174"]);
/** 局域网/回环内的前端开发地址（http(s)://<lan-ip>:<dev-port>）视为可信来源：
 *  vite 前端以 host=0.0.0.0 启动，同事通过局域网 IP 访问时浏览器会带该 Origin，
 *  若不放行会被 CORS 回调抛错，最终被全局错误处理变成 500。 */
function isTrustedLanDevOrigin(origin: string): boolean {
  try {
    const u = new URL(origin);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    if (!FRONTEND_DEV_PORTS.has(u.port || "80")) return false;
    const host = u.hostname;
    if (host === "localhost" || host === "127.0.0.1" || host === "::1") return true;
    // 私网 IPv4（10.x / 172.16-31.x / 192.168.x）
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    if (!m) return false;
    const [a, b] = [Number(m[1]), Number(m[2])];
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  } catch { return false; }
}

app.use(cors({
  origin(origin, callback) {
    // 未授权来源不抛错：cors 库回调 false 时不给响应加 CORS 头，由浏览器同源策略拦截；
    // 避免原实现 callback(new Error(...)) 被全局错误处理变成 500 Internal Server Error。
    if (!origin || allowedOrigins.has(origin) || isTrustedLanDevOrigin(origin)) callback(null, true);
    else callback(null, false);
  },
}));
app.use(express.json({ limit: "10mb" }));
// FIX-P1-CORS：跨源注入脚本用 text/plain 回传（简单请求无预检），需解析纯文本请求体
app.use(express.text({ type: "text/plain", limit: "10mb" }));

// 前端错误上报（无需认证）
app.post("/api/errors", (req, res) => {
  const { message, stack, pathname } = req.body || {};
  if (message) {
    console.error(`[FE Error] ${pathname || "/"}: ${message}`);
    if (stack) console.error(`  ${stack.split("\n").slice(0, 5).join("\n  ")}`);
  }
  res.status(204).send("");
});

// ---- Core CRUD Routes ----

app.use("/api/cases", casesRouter);
app.use("/api/executions", executionsRouter);
app.use("/api/reports", reportsRouter);
app.use("/api/elements", elementsRouter);
app.use("/api/environments", environmentsRouter);
app.use("/api/schedules", schedulesRouter);
app.use("/api/alerts", alertsRouter);
app.use("/api/stats", statsRouter);
app.use("/api/settings", settingsRouter);
app.use("/api/recorder", recorderRouter);
app.use("/api/auth-states", authStatesRouter);
app.use("/api/modules", modulesRouter);
app.use("/api/projects", projectsRouter);
app.use("/api/autotest/api", autotestApiRouter);
app.use("/api/autotest/ui", autotestUiRouter);
app.use("/api/autotest/app", createAppAutomationRouter());
app.use("/api/ai", aiRouter);
app.use("/api/task-center", createTaskCenterRouter());
app.use("/api/testcase-center", createTestcaseCenterRouter());
app.use("/api/api-tests", apiTestsRouter);
app.use("/api/performance-tests", performanceTestsRouter);
app.use("/api/requirement-review", createRequirementRouter(getDb()));
app.use("/api/knowledge", createKnowledgeRouter());
app.use("/api/mcp", createMcpRouter());
app.use("/api/skills", createSkillsRouter());

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", service: "auto-detect-api", timestamp: new Date().toISOString() });
});

// 需要脱敏的敏感请求头（避免回显 Cookie/Authorization 等凭据）
const SENSITIVE_HEADERS = new Set(["cookie", "authorization", "set-cookie", "x-api-key", "proxy-authorization"]);

app.all("/api/echo", (req, res) => {
  const headers: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(req.headers)) {
    headers[key] = SENSITIVE_HEADERS.has(key.toLowerCase()) ? "***" : value;
  }
  res.json({
    method: req.method,
    query: req.query,
    headers,
    body: req.body ?? null,
  });
});

// ---- Auto-Detect Routes ----

/** POST /api/auto-detect/open — launch browser, navigate to URL, inject floating button */
app.post("/api/auto-detect/open", async (req, res) => {
  try {
    const { url, headless = false } = req.body;
    if (!url) {
      res.status(400).json({ error: "url is required" });
      return;
    }

    const protocol = req.protocol;
    const host = req.get("host") || `localhost:${PORT}`;
    const apiBaseUrl = `${protocol}://${host}`;

    const { sessionId } = await openPage(url, headless, apiBaseUrl);
    res.json({ sessionId, status: "ready" });
  } catch (err: any) {
    console.error("open error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/auto-detect/scan/:sessionId */
app.post("/api/auto-detect/scan/:sessionId", async (req, res) => {
  try {
    const { sessionId } = req.params;
    const result = await scanPageElements(sessionId);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/auto-detect/report/:sessionId
 *  FIX-P1-CORS：注入脚本从「目标页 origin」回传，application/json 会触发预检且被 CORS 白名单拦截
 *  （主流程必然失败）。改为：脚本用 text/plain（CORS 简单请求，无预检）+ 本路由显式放行跨源读取。
 */
app.post("/api/auto-detect/report/:sessionId", (req, res) => {
  // 目标页 origin 不可预知，此端点仅接收「当前会话的元素扫描结果」，放行跨源读取以让脚本拿到回执
  res.setHeader("Access-Control-Allow-Origin", "*");
  try {
    const { sessionId } = req.params;
    // express.text 中间件把 text/plain 请求体解析为字符串，这里统一转对象
    const rawBody = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const { elements } = rawBody as { elements: DetectedElement[] };
    if (!Array.isArray(elements)) {
      res.status(400).json({ error: "elements array required" });
      return;
    }
    const result = receiveReport(sessionId, elements);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/auto-detect/status/:sessionId */
app.get("/api/auto-detect/status/:sessionId", (req, res) => {
  const session = getSession(req.params.sessionId);
  if (!session) {
    res.status(404).json({ error: "session not found" });
    return;
  }
  res.json({
    sessionId: session.sessionId,
    url: session.url,
    status: session.status,
    elementCount: session.elements.length,
  });
});

/** GET /api/auto-detect/elements/:sessionId */
app.get("/api/auto-detect/elements/:sessionId", (req, res) => {
  const elems = getSessionElements(req.params.sessionId);
  res.json({ elements: elems });
});

/** POST /api/auto-detect/close/:sessionId */
app.post("/api/auto-detect/close/:sessionId", async (req, res) => {
  try {
    await closePage(req.params.sessionId);
    res.json({ status: "closed" });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ---- OpenAPI 文档注册（在所有路由注册之后） ----
registerOpenApiDocs(app);

// ---- 全局错误处理中间件（必须注册在所有路由之后，才能捕获路由冒出的错误与 JSON 解析错误） ----
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const error = err as { status?: number; message?: string; stack?: string };
  const detail = error.stack || error.message || String(error);
  console.error("[Unhandled Error]", detail);
  // 持久化 500 堆栈到 api/data/error.log，便于事后定位（控制台重启会丢）
  if (!(error.status && error.status >= 400 && error.status < 500)) {
    try {
      const logPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "error.log");
      fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${_req.method} ${_req.originalUrl}\n${detail}\n\n`);
    } catch { /* 日志写入失败不影响响应 */ }
  }
  const statusCode = (error.status && error.status >= 400 && error.status < 500) ? error.status : 500;
  res.status(statusCode).json({
    error: statusCode === 500 ? "Internal Server Error" : error.message || "Error",
  });
});

// FIX-P0-BIND：默认仅监听本机回环地址（修复"0.0.0.0 全网卡监听且无鉴权"的暴露面）。
// 需要局域网访问（如本地执行器/远程浏览器）时，显式设置环境变量 HOST=0.0.0.0 启动。
const HOST = process.env.HOST || "127.0.0.1";
const server: Server = app.listen(PORT, HOST, () => {
  console.log(`[API] Server listening on ${HOST}:${PORT}` + (HOST === "127.0.0.1" ? "（默认仅本机可访问；如需局域网访问请设置 HOST 环境变量）" : ""));
  console.log(`  Routes: /api/cases, /api/executions, /api/reports, /api/elements`);
  console.log(`  Routes: /api/environments, /api/schedules, /api/alerts, /api/stats`);
  console.log(`  Routes: /api/auto-detect/*, /api/settings, /api/modules, /api/api-tests, /api/performance-tests`);
  // 启动兜底：重启前卡住的执行记录标记为失败（内存队列已丢失）
  markInterruptedExecutions();
  markInterruptedPerformanceRuns();
  initializeScheduler();
  initializeTaskCenterScheduler();
});

// ---- 优雅停机 ----
const SHUTDOWN_TIMEOUT_MS = 5000;
let shuttingDown = false;

async function gracefulShutdown(signal: string): Promise<void> {
  if (shuttingDown) return; // 防止重复触发（如连按两次 Ctrl+C）
  shuttingDown = true;
  console.log(`[API] 收到 ${signal}，开始优雅停机...`);

  // 1. 停止定时调度器，避免停机期间再触发新任务
  try { shutdownScheduler(); } catch (error) {
    console.error("[API] 停止调度器失败:", error instanceof Error ? error.message : error);
  }
  try { shutdownTaskCenterScheduler(); } catch (error) {
    console.error("[API] 停止任务中心调度器失败:", error instanceof Error ? error.message : error);
  }

  // 2. 停止接收新请求，等待在途请求结束（最多 SHUTDOWN_TIMEOUT_MS，之后强制退出）
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(forcedTimer);
      resolve();
    };
    const forcedTimer = setTimeout(() => {
      console.warn(`[API] 等待在途请求超时（${SHUTDOWN_TIMEOUT_MS / 1000} 秒），强制关闭`);
      finish();
    }, SHUTDOWN_TIMEOUT_MS);
    forcedTimer.unref();
    server.close(() => finish());
    // 关闭空闲的 keep-alive 连接，让 close 回调不必等空闲连接超时
    server.closeIdleConnections();
  });

  // 3. 尽力关闭活动的浏览器/录制会话（Playwright context/page）
  try { await closeAllAutoDetectSessions(); } catch (error) {
    console.error("[API] 关闭 auto-detect 会话失败:", error instanceof Error ? error.message : error);
  }
  try { await closeAllRecordingSessions(); } catch (error) {
    console.error("[API] 关闭录制会话失败:", error instanceof Error ? error.message : error);
  }

  // 4. 关闭数据库（WAL 落盘）后退出
  try { closeDb(); } catch (error) {
    console.error("[API] 关闭数据库失败:", error instanceof Error ? error.message : error);
  }
  process.exit(0);
}

process.on("SIGINT", () => { void gracefulShutdown("SIGINT"); });
process.on("SIGTERM", () => { void gracefulShutdown("SIGTERM"); });
