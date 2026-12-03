/**
 * APP 自动化 API 端到端冒烟测试（针对本地后端实例）。
 * 用法：node scripts/smoke-app-api.mjs [baseUrl]
 */
const BASE = (process.argv[2] || "http://127.0.0.1:3011") + "/api/autotest/app";
const PROJECT = "smoke-app-001";

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log("ok   - " + msg); else { console.error("FAIL - " + msg); failed++; } };
const section = (t) => console.log("\n=== " + t + " ===");

async function req(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  return { status: res.status, json };
}

const q = `?projectId=${PROJECT}`;

section("1. 创建设备");
const dev = await req("POST", `/devices${q}`, {
  projectId: PROJECT, name: "Pixel 7 模拟器", udid: "emulator-5554",
  platform: "Android", deviceType: "emulator", osVersion: "13", appiumPort: 4723,
});
ok(dev.status === 201 && !!dev.json.id, "创建设备成功 id=" + dev.json.id);
ok(dev.json.name === "Pixel 7 模拟器" && dev.json.isOnline === false, "设备字段回显正确");

section("2. 创建应用");
const app = await req("POST", `/apps${q}`, {
  projectId: PROJECT, name: "商城App", packageName: "com.example.shop",
  platform: "Android", version: "1.0.0", activityName: ".MainActivity",
});
ok(app.status === 201 && !!app.json.id, "创建应用成功 id=" + app.json.id);
ok(app.json.packageName === "com.example.shop", "包名回显正确");

section("3. 创建模块");
const mod = await req("POST", `/modules${q}`, { projectId: PROJECT, name: "登录模块" });
ok(mod.status === 201 && !!mod.json.id, "创建模块成功 id=" + mod.json.id);
ok(mod.json.level === 1, "根模块 level=1");

const child = await req("POST", `/modules${q}`, { projectId: PROJECT, name: "子模块", parentId: mod.json.id });
ok(child.json.level === 2, "子模块 level=2");

section("4. 创建用例（含 5 个步骤）");
const tc = await req("POST", `/testcases${q}`, {
  projectId: PROJECT, name: "登录-正确密码", moduleId: mod.json.id, appId: app.json.id,
  level: "P1", precondition: "已安装应用", expectedResult: "进入首页",
  steps: [
    { action: "launch_app", locatorStrategy: "accessibility id", locatorValue: "", text: "", timeout: 10, description: "启动应用", expectedResult: "" },
    { action: "input", locatorStrategy: "id", locatorValue: "username", text: "13800138000", timeout: 10, description: "输入手机号", expectedResult: "" },
    { action: "input", locatorStrategy: "id", locatorValue: "password", text: "Pass1234", timeout: 10, description: "输入密码", expectedResult: "" },
    { action: "click", locatorStrategy: "accessibility id", locatorValue: "login_btn", timeout: 10, description: "点击登录", expectedResult: "" },
    { action: "assert", locatorStrategy: "id", locatorValue: "home_title", timeout: 10, description: "校验首页", expectedResult: "首页" },
  ],
});
ok(tc.status === 201 && !!tc.json.id, "创建用例成功 id=" + tc.json.id);
ok(Array.isArray(tc.json.steps) && tc.json.steps.length === 5, "步骤数为 5，实际 " + (tc.json.steps || []).length);
ok(tc.json.steps[1].text === "13800138000", "步骤文本回显正确");
ok(tc.json.steps[4].expectedResult === "首页", "断言预期回显正确");

section("5. 步骤校验：click 缺定位表达式应被拒绝");
const bad = await req("POST", `/testcases${q}`, {
  projectId: PROJECT, name: "非法用例",
  steps: [{ action: "click", locatorStrategy: "xpath", locatorValue: "", text: "", timeout: 10 }],
});
ok(bad.status === 400 && !!bad.json.error, "非法步骤被拒绝：" + bad.json.error);

section("5b. input 缺输入文本应被拒绝");
const bad2 = await req("POST", `/testcases${q}`, {
  projectId: PROJECT, name: "非法用例2",
  steps: [{ action: "input", locatorStrategy: "id", locatorValue: "u", text: "", timeout: 10 }],
});
ok(bad2.status === 400 && !!bad2.json.error, "缺输入文本被拒绝：" + bad2.json.error);

section("6. 演练模式执行");
const run = await req("POST", `/testcases/${tc.json.id}/run${q}`, {
  projectId: PROJECT, deviceId: dev.json.id, appId: app.json.id, dryRun: true,
});
ok(run.status === 200, "执行接口返回 200");
ok(run.json.status === "success", "演练模式整体状态 success，实际 " + run.json.status);
ok(run.json.totalSteps === 5, "执行步骤数 5，实际 " + run.json.totalSteps);
ok(Array.isArray(run.json.stepResults) && run.json.stepResults.length === 5, "stepResults 长度 5");
const assertStep = (run.json.stepResults || []).find((s) => s.action === "assert");
ok(assertStep && assertStep.status === "skipped", "演练模式下 assert 记为 skipped");

section("7. 批量执行");
const batch = await req("POST", `/batch-run${q}`, {
  projectId: PROJECT, deviceId: dev.json.id, appId: app.json.id, testcaseIds: [tc.json.id], dryRun: true,
});
ok(batch.status === 200 && batch.json.total === 1, "批量执行数量 1");
ok(batch.json.passed === 1 && batch.json.failed === 0, "批量执行全部通过");
ok(!!batch.json.batchId, "返回 batchId");

section("8. 列表与执行记录");
const list = await req("GET", `/testcases${q}`);
ok(list.status === 200 && list.json.total >= 1, "用例列表总数 " + list.json.total);
const execs = await req("GET", `/executions${q}`);
ok(execs.status === 200 && execs.json.total >= 2, "执行记录数 " + execs.json.total + "（单跑 + 批量）");
ok(execs.json.items[0].stepResults.length === 5, "执行记录含步骤明细");

section("9. 模块过滤（含子孙模块）");
const byModule = await req("GET", `/testcases${q}&moduleId=${mod.json.id}`);
ok(byModule.json.total >= 1, "按模块过滤命中 " + byModule.json.total);
const byChild = await req("GET", `/testcases${q}&moduleId=${child.json.id}`);
ok(byChild.json.total === 0, "子模块下无用例时返回 0");

section("10. 更新用例（全量替换步骤）");
const upd = await req("PUT", `/testcases/${tc.json.id}${q}`, {
  projectId: PROJECT, name: "登录-正确密码(改)", moduleId: mod.json.id, appId: app.json.id, level: "P0",
  steps: [{ action: "click", locatorStrategy: "id", locatorValue: "btn", timeout: 5, description: "单步", expectedResult: "" }],
});
ok(upd.status === 200 && upd.json.name === "登录-正确密码(改)", "更新名称生效");
ok(upd.json.level === "P0", "更新等级生效");
ok(upd.json.steps.length === 1, "步骤全量替换为 1 条，实际 " + upd.json.steps.length);

section("11. 删除保护：模块下有用例时不可删");
const delMod = await req("DELETE", `/modules/${mod.json.id}${q}`);
ok(delMod.status === 400, "有用例的模块删除被拒绝：" + delMod.json.error);

section("12. 清理");
await req("DELETE", `/testcases/${tc.json.id}${q}`);
await req("DELETE", `/modules/${child.json.id}${q}`);
await req("DELETE", `/modules/${mod.json.id}${q}`);
await req("DELETE", `/apps/${app.json.id}${q}`);
await req("DELETE", `/devices/${dev.json.id}${q}`);
const after = await req("GET", `/testcases${q}`);
ok(after.json.total === 0, "清理后用例数为 0，实际 " + after.json.total);

console.log(failed === 0 ? "\n全部冒烟测试通过" : `\n${failed} 项失败`);
process.exit(failed === 0 ? 0 : 1);
