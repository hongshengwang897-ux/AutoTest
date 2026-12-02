// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { buildLocatorSelector } from "../pages/ui-automation/locator";

describe("buildLocatorSelector", () => {
  it("maps each locator type to its selector form", () => {
    expect(buildLocatorSelector({ locatorType: "css", locatorValue: ".btn" })).toBe(".btn");
    expect(buildLocatorSelector({ locatorType: "xpath", locatorValue: "//div" })).toBe("xpath=//div");
    expect(buildLocatorSelector({ locatorType: "text", locatorValue: "登录" })).toBe("text=登录");
    expect(buildLocatorSelector({ locatorType: "role", locatorValue: "button" })).toBe("role=button");
    expect(buildLocatorSelector({ locatorType: "label", locatorValue: "用户名" })).toBe("label=用户名");
    expect(buildLocatorSelector({ locatorType: "placeholder", locatorValue: "请输入" })).toBe("placeholder=请输入");
    expect(buildLocatorSelector({ locatorType: "test_id", locatorValue: "submit" })).toBe('[data-testid="submit"]');
    expect(buildLocatorSelector({ locatorType: "id", locatorValue: "username" })).toBe("#username");
    expect(buildLocatorSelector({ locatorType: "name", locatorValue: "q" })).toBe('[name="q"]');
  });

  it("appends nth(i) for css/text-like types when index > 0", () => {
    expect(buildLocatorSelector({ locatorType: "css", locatorValue: ".btn", locatorIndex: 2 })).toBe(".btn.nth(2)");
    expect(buildLocatorSelector({ locatorType: "text", locatorValue: "登录", locatorIndex: 1 })).toBe("text=登录.nth(1)");
    expect(buildLocatorSelector({ locatorType: "css", locatorValue: ".btn", locatorIndex: 0 })).toBe(".btn");
  });

  it("appends [i] for xpath when index > 0", () => {
    expect(buildLocatorSelector({ locatorType: "xpath", locatorValue: "//div", locatorIndex: 2 })).toBe("xpath=//div[2]");
  });

  it("returns empty string for empty locatorValue", () => {
    expect(buildLocatorSelector({ locatorType: "css", locatorValue: "" })).toBe("");
    expect(buildLocatorSelector({ locatorType: "css" })).toBe("");
  });
});
