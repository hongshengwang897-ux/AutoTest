/**
 * UI 自动化 — 定位器工具
 *
 * 将元素的主定位（locatorType/locatorValue/locatorIndex）转换为
 * Playwright 风格的选择器字符串。
 */
export interface LocatorInput {
  locatorType?: string;
  locatorValue?: string;
  locatorIndex?: number;
}

/** 把元素定位信息拼成 Playwright 选择器；空 locatorValue 返回 "" */
export function buildLocatorSelector(el: LocatorInput): string {
  const type = String(el.locatorType || "css");
  const value = el.locatorValue == null ? "" : String(el.locatorValue);
  if (!value) return "";
  const idx = Number(el.locatorIndex) || 0;

  let base: string;
  switch (type) {
    case "xpath": base = `xpath=${value}`; break;
    case "text": base = `text=${value}`; break;
    case "role": base = `role=${value}`; break;
    case "label": base = `label=${value}`; break;
    case "placeholder": base = `placeholder=${value}`; break;
    case "test_id": base = `[data-testid="${value}"]`; break;
    case "id": base = `#${value}`; break;
    case "name": base = `[name="${value}"]`; break;
    case "css":
    default: base = value; break;
  }

  if (idx > 0) base = type === "xpath" ? `${base}[${idx}]` : `${base}.nth(${idx})`;
  return base;
}

export default buildLocatorSelector;
