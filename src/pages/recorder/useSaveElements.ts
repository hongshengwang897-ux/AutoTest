// ---- 保存元素 Hook：把录制步骤导出到元素库 ----

import { useState } from "react";
import { useElementStore } from "@/store/elementStore";
import { urlPathname } from "./urlUtils";
import type { RecordedStep } from "@/types";

export function useSaveElements(setError: (error: string | null) => void) {
  const addElements = useElementStore((s) => s.addElements);
  const [savingElements, setSavingElements] = useState(false);
  const [elementNotice, setElementNotice] = useState<string | null>(null);

  const handleSaveElements = async (steps: RecordedStep[], url: string) => {
    setError(null);
    setElementNotice(null);
    const elements = steps
      .filter((s) => s.selector && s.target)
      .map((s) => ({
        name: s.target.slice(0, 40),
        type: s.action === "fill" ? "input" : s.action === "select" ? "select" : s.action === "check" || s.action === "uncheck" ? "checkbox" : "button",
        selector: s.selector,
        selectorType: "css" as const,
        page: urlPathname(url),
        tags: ["录制"],
        source: "recorder" as const,
      }));
    if (elements.length === 0) {
      setError("当前录制步骤中没有可保存的页面元素");
      return;
    }
    setSavingElements(true);
    const result = await addElements(elements);
    setSavingElements(false);
    if (result.ok) setElementNotice(`已保存 ${elements.length} 个元素到元素库`);
    else setError(result.error || "元素保存失败");
  };

  return { savingElements, elementNotice, handleSaveElements };
}
