/**
 * 测试报告导出共享工具 — HTML 自包含报告构建 + 文件下载
 *
 * 使用方：
 * - 接口自动化 → 测试报告（ApiReports）
 * - 报告中心 → 自动化测试报告页签（Reports）
 */

// FIX-D4: 补充单引号转义（&#39;）——属性值用单引号包裹时防止提前闭合注入
const escapeHtml = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** FIX-D4: Windows 保留设备名（不区分大小写，含 CON.txt 这类带扩展名形式） */
const WINDOWS_RESERVED_NAME = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

function safeFilename(name: string): string {
  // FIX-D4: 非法字符替换 → 控制字符剔除 → 限长 → 去结尾点/空格（Windows 不允许）→ 保留名加前缀
  const cleaned = (name || "report")
    .replace(/[\\/:*?"<>|]/g, "_")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f]/g, "")
    .slice(0, 60)
    .replace(/[. ]+$/, "");
  const base = cleaned || "report";
  return WINDOWS_RESERVED_NAME.test(base.split(".")[0]) ? `_${base}` : base;
}

function downloadText(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** 报告详情 → 自包含 HTML（离线可看 / 可打印，失败步骤默认展开） */
function buildReportHtml(d: any): string {
  const ok = d.status === "success";
  const steps: any[] = Array.isArray(d.details) ? d.details : [];
  const stepHtml = steps.map((s: any, i: number) => {
    const req = s.request || {};
    const resp = s.response || {};
    const validators: any[] = Array.isArray(s.validators) ? s.validators : [];
    const extracted = s.extractedVariables || {};
    const assertionHtml = validators.length
      ? `<table><thead><tr><th>来源</th><th>目标</th><th>比较器</th><th>期望</th><th>实际</th><th>结果</th></tr></thead><tbody>${validators.map((v: any) =>
          `<tr><td>${escapeHtml(v.source || "")}</td><td class="mono">${escapeHtml(v.target || "-")}</td><td>${escapeHtml(v.operator || "")}</td><td class="mono">${escapeHtml(v.expected ?? "")}</td><td class="mono">${escapeHtml(v.actual ?? "")}</td><td class="${v.passed ? "ok" : "fail"}">${v.passed ? "通过" : "失败"}</td></tr>`).join("")}</tbody></table>`
      : `<p class="muted">无断言</p>`;
    const extractedHtml = Object.keys(extracted || {}).length
      ? `<table><thead><tr><th>变量名</th><th>值</th></tr></thead><tbody>${Object.entries(extracted).map(([k, v]) =>
          `<tr><td class="mono">${escapeHtml(k)}</td><td class="mono">${escapeHtml(String(v))}</td></tr>`).join("")}</tbody></table>`
      : "";
    return `<details class="step" ${s.success ? "" : "open"}>
<summary><span class="badge ${s.success ? "ok" : "fail"}">${s.success ? "通过" : "失败"}</span><span class="mono">#${i + 1}　${escapeHtml(String(req.method || "GET").toUpperCase())} ${escapeHtml(req.url || "-")}</span></summary>
<div class="body">
<h4>请求</h4><pre>${escapeHtml(JSON.stringify(req, null, 2))}</pre>
<h4>响应（${escapeHtml(resp?.statusCode ?? "—")}）</h4><pre>${escapeHtml(typeof resp?.body === "string" ? resp.body.slice(0, 4000) : JSON.stringify(resp ?? {}, null, 2))}</pre>
<h4>断言</h4>${assertionHtml}
${extractedHtml ? `<h4>提取变量</h4>${extractedHtml}` : ""}
</div></details>`;
  }).join("");

  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${escapeHtml(d.name)} — 测试报告</title>
<style>
* { box-sizing: border-box; }
body { font: 13px/1.6 "Segoe UI","PingFang SC","Microsoft YaHei",sans-serif; color:#172033; margin:0; background:#f3f6fa; }
.wrap { max-width: 960px; margin: 0 auto; padding: 24px 16px 48px; }
header { display:flex; align-items:center; gap:12px; flex-wrap:wrap; }
h1 { font-size: 20px; margin: 0; }
.badge { display:inline-block; padding:2px 10px; border-radius:999px; font-size:12px; font-weight:600; }
.badge.ok { background:#ecfdf5; color:#059669; border:1px solid #a7f3d0; }
.badge.fail { background:#fef2f2; color:#dc2626; border:1px solid #fecaca; }
.badge.big { font-size:14px; padding:4px 14px; }
.meta { display:grid; grid-template-columns:repeat(auto-fit,minmax(140px,1fr)); gap:10px; margin:16px 0; }
.card { background:#fff; border:1px solid #e2e8f0; border-radius:10px; padding:10px 14px; }
.card b { display:block; font-size:15px; margin-top:2px; }
.card span { color:#64748b; font-size:12px; }
.step { background:#fff; border:1px solid #e2e8f0; border-radius:10px; margin:10px 0; }
summary { cursor:pointer; padding:10px 14px; display:flex; align-items:center; gap:10px; }
.mono { font-family: Consolas,"JetBrains Mono",monospace; }
.body { border-top:1px solid #eef2f7; padding:12px 14px; }
h4 { margin:12px 0 6px; font-size:13px; color:#475569; }
pre { background:#f1f5f9; border-radius:8px; padding:10px; overflow:auto; max-height:320px; white-space:pre-wrap; word-break:break-all; font-size:12px; margin:0; }
table { width:100%; border-collapse:collapse; background:#fff; }
th, td { border:1px solid #e2e8f0; padding:6px 8px; text-align:left; font-size:12px; }
th { background:#f8fafc; color:#475569; }
td.ok { color:#059669; font-weight:600; } td.fail { color:#dc2626; font-weight:600; }
.muted { color:#94a3b8; font-size:12px; }
footer { margin-top:24px; color:#94a3b8; font-size:12px; text-align:center; }
</style></head>
<body><div class="wrap">
<header><h1>${escapeHtml(d.name)}</h1><span class="badge big ${ok ? "ok" : "fail"}">${ok ? "成功" : "失败"}</span></header>
<section class="meta">
<div class="card"><span>通过 / 总数</span><b>${Number(d.passedCount) || 0} / ${Number(d.totalCount) || 0}</b></div>
<div class="card"><span>失败数</span><b>${Number(d.failedCount) || 0}</b></div>
<div class="card"><span>总耗时</span><b>${Number(d.duration) || 0} ms</b></div>
<div class="card"><span>步骤明细</span><b>${steps.length}</b></div>
<div class="card"><span>导出时间</span><b>${escapeHtml(new Date().toLocaleString("zh-CN", { hour12: false }))}</b></div>
</section>
${stepHtml || '<p class="muted">本报告没有步骤明细。</p>'}
<footer>由 AutoTest 平台导出 · 接口自动化测试报告</footer>
</div></body></html>`;
}

export { escapeHtml, safeFilename, downloadText, stamp, buildReportHtml };
