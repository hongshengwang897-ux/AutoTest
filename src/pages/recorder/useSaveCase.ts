// ---- 保存用例 Hook：对话框状态 + AutoTest 用例落库流程 ----

import { useState } from "react";
import type { RecordedStep } from "@/types";
import { autotestService } from "@/api/services";
import { useProjectStore } from "@/store/projectStore";
import { urlHostname } from "./urlUtils";

export function useSaveCase({
  url,
  steps,
  setError,
}: {
  url: string;
  steps: RecordedStep[];
  setError: (error: string | null) => void;
}) {
  const currentProjectId = useProjectStore((s) => s.currentProjectId);
  const [showSaveDialog, setShowSaveDialog] = useState(false);
  const [caseName, setCaseName] = useState("");
  const [caseDescription, setCaseDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedCaseId, setSavedCaseId] = useState<string | null>(null);

  const handleOpenSaveDialog = () => {
    // 默认名称：域名 + 时间
    const host = urlHostname(url);
    setCaseName(host ? `${host}_录制用例_${new Date().toLocaleDateString("zh-CN")}` : `录制用例_${new Date().toLocaleString("zh-CN")}`);
    setCaseDescription(`由录制器自动生成，包含 ${steps.length} 个步骤`);
    setSavedCaseId(null);
    setShowSaveDialog(true);
  };

  const closeSaveDialog = () => setShowSaveDialog(false);

  const handleSaveCase = async () => {
    if (!caseName.trim()) return;
    setSaving(true);

    try {
      // 保存到 AutoTest 风格 UI 自动化模型：页面 → 元素 → 页面步骤 → 步骤明细 → 用例
      const projectId = currentProjectId;
      const host = urlHostname(url);

      // 1. 页面
      const pageRes = await autotestService.uiPages.create({
        projectId, name: host ? `${host} 录制页面` : "录制页面", url,
        description: `由录制器于 ${new Date().toLocaleString("zh-CN")} 生成`,
      });
      if (!pageRes.ok) { setError(pageRes.error || "保存页面失败"); return; }
      const pageId = pageRes.data.id;

      // 2. 页面步骤（可复用的操作集合）
      const stepRes = await autotestService.uiPageSteps.create({
        projectId, pageId, name: caseName.trim(),
        description: caseDescription.trim() || `${steps.length} 个录制步骤`,
      });
      if (!stepRes.ok) { setError(stepRes.error || "保存页面步骤失败"); return; }
      const pageStepId = stepRes.data.id;

      // 3. 步骤明细（元素操作 / 断言）
      const recorded = steps.filter((s) => s.selector || s.assertion);
      const existingElements = await autotestService.uiElements.list({ projectId, pageId });
      const elementCache = new Map<string, string>();
      for (const el of existingElements.data?.items || []) {
        if (!elementCache.has(el.locatorValue)) elementCache.set(el.locatorValue, el.id);
      }
      const elementFailures = await saveStepDetails(projectId, pageId, pageStepId, recorded, elementCache);

      // 5. 用例（引用页面步骤）
      const caseRes = await autotestService.uiTestcases.create({
        projectId, name: caseName.trim(),
        description: caseDescription.trim() || `${steps.length} 个录制步骤`,
        level: "P2", status: "draft",
      });
      if (!caseRes.ok) { setError(caseRes.error || "保存用例失败"); return; }

      const linkRes = await autotestService.uiCaseStepDetails.create({
        projectId, testCaseId: caseRes.data.id, pageStepId, caseSort: 0, caseData: "{}", errorRetry: 0,
      });
      if (!linkRes.ok) throw new Error(linkRes.error || "用例与页面步骤关联失败，用例将无法执行");

      setSavedCaseId(caseRes.data.id);
      if (elementFailures > 0) {
        // 非致命：用例已保存，但部分元素自动创建失败要如实告知
        setError(`用例已保存，但 ${elementFailures} 个元素自动创建失败，对应步骤可能无法执行`);
      }
      setTimeout(() => setShowSaveDialog(false), 1200);
    } catch (err: any) {
      setError(err?.message || "保存失败");
    } finally {
      setSaving(false);
    }
  };

  return {
    showSaveDialog, caseName, caseDescription, saving, savedCaseId,
    setCaseName, setCaseDescription, handleOpenSaveDialog, closeSaveDialog, handleSaveCase,
  };
}

// 4. 逐条写入步骤明细（元素按选择器复用）；返回自动创建失败的元素数（非致命，调用方如实提示）
async function saveStepDetails(
  projectId: string,
  pageId: string,
  pageStepId: string,
  recorded: RecordedStep[],
  elementCache: Map<string, string>,
): Promise<number> {
  let elementFailures = 0;
  for (let i = 0; i < recorded.length; i += 1) {
    const step = recorded[i];
    const isAssert = step.action === "assert";
    let elementId = "";
    if (!isAssert && step.selector) {
      const cached = elementCache.get(step.selector);
      if (cached) {
        elementId = cached;
      } else {
        const elRes = await autotestService.uiElements.create({
          projectId, pageId, name: step.target || step.selector.slice(0, 30),
          locatorType: "css", locatorValue: step.selector,
        });
        if (elRes.ok) {
          elementId = elRes.data.id;
          elementCache.set(step.selector, elementId);
        } else {
          elementFailures += 1;
        }
      }
    }
    const detailRes = await autotestService.uiPageStepDetails.create({
      projectId, pageStepId, stepType: isAssert ? 1 : 0, elementId, stepSort: i,
      opeKey: step.action, opeValue: JSON.stringify({ value: step.value ?? "", assertion: step.assertion ?? "" }),
      description: step.description || "",
    });
    if (!detailRes.ok) throw new Error(detailRes.error || "步骤明细写入失败");
  }
  return elementFailures;
}
