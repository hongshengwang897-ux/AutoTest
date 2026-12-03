// ---- 录制脚本生成 / 事件转换（纯函数，从 Recorder.tsx 抽出）----

import type { RecordedStep } from "@/types";
import type { InlineAuthState } from "@/lib/scriptCodegen";
import type { RawEvent } from "./types";

function jsString(value: string | undefined): string {
  return JSON.stringify(value || "");
}

export function mergeRawEvents(previous: RawEvent[], incoming: RawEvent[]): RawEvent[] {
  const merged = new Map(previous.map((event) => [event.id, event]));
  for (const event of incoming) merged.set(event.id, event);
  return [...merged.values()];
}

function pushAuthPreamble(lines: string[], authState: InlineAuthState): void {
  lines.push("// ⚠️ 安全提示：本脚本内联了真实登录态 Cookie/Token，请勿提交到代码仓库或分享给他人。");
  lines.push(`const authState = ${JSON.stringify(authState, null, 2)};`);
  lines.push("");
  lines.push("test('录制的测试用例', async ({ browser }) => {");
  lines.push("  const context = await browser.newContext({ storageState: authState as any });");
  lines.push("  const page = await context.newPage();");
}

function pushStepLines(lines: string[], steps: RecordedStep[]): boolean {
  let hasNavigate = false;
  for (const step of steps) {
    if (step.action === "navigate") {
      const url = step.target.startsWith("http") ? step.target : step.value || step.target;
      lines.push(`  await page.goto(${jsString(url)});`);
      hasNavigate = true;
    } else if (step.action === "click") {
      lines.push(`  await page.click(${jsString(step.selector)});`);
    } else if (step.action === "fill") {
      lines.push(`  await page.fill(${jsString(step.selector)}, ${jsString(step.value)});`);
    } else if (step.action === "select") {
      lines.push(`  await page.selectOption(${jsString(step.selector)}, ${jsString(step.value)});`);
    } else if (step.action === "hover") {
      lines.push(`  await page.hover(${jsString(step.selector)});`);
    } else if (step.action === "check") {
      lines.push(`  await page.check(${jsString(step.selector)});`);
    } else if (step.action === "uncheck") {
      lines.push(`  await page.uncheck(${jsString(step.selector)});`);
    } else if (step.action === "assert") {
      lines.push(`  await expect(page.locator(${jsString(step.selector)})).toBeVisible();`);
    } else if (step.action === "scroll") {
      lines.push(`  await page.evaluate(() => window.scrollTo(0, ${step.value || 0}));`);
    }
  }
  return hasNavigate;
}

export function generatePlaywrightCode(steps: RecordedStep[], initialUrl?: string, authState?: InlineAuthState | null): string {
  const hasAuth = !!(authState && (authState.cookies?.length || authState.origins?.some((o) => o.localStorage?.length)));
  const lines: string[] = [
    "import { test, expect } from '@playwright/test';",
    "",
  ];
  if (hasAuth) {
    pushAuthPreamble(lines, authState!);
  } else {
    lines.push("test('录制的测试用例', async ({ page }) => {");
  }

  // 始终包含初始URL导航（录制在浏览阶段之后开始，初始goto不在事件中）
  if (initialUrl && initialUrl.startsWith("http")) {
    lines.push(`  await page.goto(${jsString(initialUrl)});`);
  }

  const hasNavigate = pushStepLines(lines, steps);

  if (!hasNavigate) {
    lines.unshift("", `  // 未捕获到页面导航，请手动添加 page.goto()`);
  }

  lines.push("});");
  return lines.join("\n");
}

function rawEventCode(evt: RawEvent): string {
  switch (evt.action) {
    case "navigate":
      return `await page.goto(${jsString(evt.target)});`;
    case "click":
      return evt.selector ? `await page.click(${jsString(evt.selector)});` : `// click on ${evt.target}`;
    case "fill":
      return evt.selector
        ? `await page.fill(${jsString(evt.selector)}, ${jsString(evt.value)});`
        : `// fill ${evt.target}`;
    case "select":
      return evt.selector
        ? `await page.selectOption(${jsString(evt.selector)}, ${jsString(evt.value)});`
        : `// select ${evt.target}`;
    case "hover":
      return evt.selector ? `await page.hover(${jsString(evt.selector)});` : `// hover ${evt.target}`;
    case "check":
      return evt.selector ? `await page.check(${jsString(evt.selector)});` : `// check ${evt.target}`;
    case "uncheck":
      return evt.selector ? `await page.uncheck(${jsString(evt.selector)});` : `// uncheck ${evt.target}`;
    case "assert":
      return evt.selector
        ? `await expect(page.locator(${jsString(evt.selector)})).toBeVisible();`
        : `// assert ${evt.target}`;
    case "scroll":
      return `await page.evaluate(() => window.scrollTo(0, ${evt.value || 0}));`;
    default:
      return `// ${evt.action}: ${evt.target}`;
  }
}

export function rawToStep(evt: RawEvent): RecordedStep {
  return {
    id: evt.id,
    timestamp: evt.timestamp,
    action: (evt.action as any) || "click",
    target: evt.target,
    selector: evt.selector,
    value: evt.value,
    description: evt.target ? `${evt.action} ${evt.target}` : evt.action,
    generatedCode: rawEventCode(evt),
  };
}
