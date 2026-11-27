import { Router } from "express";
import {
  deleteAuthState,
  hostOf,
  listAuthStates,
  readAuthState,
  saveAuthState,
  type AuthState,
} from "../auth-state.js";
import { _pageRefs } from "../recorder.js";

const router = Router();

/** GET /api/auth-states — 列出已保存的登录态 */
router.get("/", (_req, res) => {
  res.json({ states: listAuthStates() });
});

/** GET /api/auth-states/current/:sessionId — 导出指定录制会话当前的登录态（不落盘） */
router.get("/current/:sessionId", async (req, res) => {
  try {
    const ref = _pageRefs.get(req.params.sessionId);
    if (!ref || ref.page.isClosed()) { res.status(404).json({ error: "会话不存在或页面已关闭" }); return; }
    const state = await ref.context.storageState();
    res.json({ host: hostOf(ref.page.url()), url: ref.page.url(), state });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "导出登录态失败" });
  }
});

/** POST /api/auth-states/save/:sessionId — 保存指定录制会话的登录态 */
router.post("/save/:sessionId", async (req, res) => {
  try {
    const ref = _pageRefs.get(req.params.sessionId);
    if (!ref || ref.page.isClosed()) { res.status(404).json({ error: "会话不存在或页面已关闭" }); return; }
    const url = ref.page.url();
    const host = hostOf(url);
    if (!host) { res.status(400).json({ error: "无法从当前页面识别域名" }); return; }
    let state: AuthState;
    try {
      state = await ref.context.storageState() as AuthState;
    } catch (err) {
      res.status(400).json({ error: "导出登录态失败: " + (err instanceof Error ? err.message : String(err)) });
      return;
    }
    const cookies = state.cookies || [];
    const origins = state.origins || [];
    if (cookies.length === 0 && origins.every((o) => o.localStorage.length === 0)) {
      res.status(400).json({ error: "当前页面没有可保存的登录信息（cookies / localStorage 均为空）" });
      return;
    }
    saveAuthState(host, state, url);
    res.json({ host, url, cookies: cookies.length, origins: origins.length });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "保存登录态失败" });
  }
});

/** GET /api/auth-states/state/:host — 读取指定 host 的登录态（完整内容） */
router.get("/state/:host", (req, res) => {
  const state = readAuthState(req.params.host);
  if (!state) { res.status(404).json({ error: "未找到该域名的登录态" }); return; }
  res.json(state);
});

/** DELETE /api/auth-states/:host — 删除指定 host 的登录态 */
router.delete("/:host", (req, res) => {
  const removed = deleteAuthState(req.params.host);
  res.json({ removed });
});

export default router;
