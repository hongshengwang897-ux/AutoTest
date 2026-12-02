import { describe, it, expect } from "vitest";
import {
  oldApiCaseToInterface,
  oldApiCaseToValidators,
  oldApiCaseToExtract,
  oldStepsToUiSteps,
  oldElementToUiElement,
} from "../routes/migrate-core.js";

describe("oldApiCaseToInterface", () => {
  it("maps name/method/url and keeps headers/params/body raw", () => {
    const headers = [{ key: "Content-Type", value: "application/json" }];
    const params = [{ key: "q", value: "1" }];
    const old = { name: "登录", method: "POST", url: "/login", headers, query_params: params, body: '{"u":1}' };
    const out = oldApiCaseToInterface(old);
    expect(out.name).toBe("登录");
    expect(out.method).toBe("POST");
    expect(out.url).toBe("/login");
    expect(out.headers).toEqual(headers);
    expect(out.params).toEqual(params);
    expect(out.body).toBe('{"u":1}');
  });
});

describe("oldApiCaseToValidators", () => {
  it("maps status and json assertions, drops others, blanks undefined expected", () => {
    const assertions = [
      { source: "status", operator: "equals", target: "", expected: "200" },
      { source: "json", operator: "equals", target: "data.id", expected: "1" },
      { source: "body", operator: "contains", target: "ok", expected: "yes" },
      { source: "header", operator: "equals", target: "x-a", expected: "b" },
      { source: "json", operator: "exists", target: "data.list" },
    ];
    const out = oldApiCaseToValidators(assertions);
    expect(out).toEqual([
      { eq: ["status_code", "200"] },
      { eq: ["data.id", "1"] },
      { eq: ["data.list", ""] },
    ]);
  });

  it("returns empty array for empty assertions", () => {
    expect(oldApiCaseToValidators([])).toEqual([]);
  });
});

describe("oldApiCaseToExtract", () => {
  it("keeps variable/path, drops scope and blank variable", () => {
    const extractions = [
      { variable: "token", path: "data.token", scope: "case" },
      { variable: "", path: "data.x" },
      { variable: "id", path: "data.id" },
    ];
    expect(oldApiCaseToExtract(extractions)).toEqual([
      { variable: "token", path: "data.token" },
      { variable: "id", path: "data.id" },
    ]);
  });
});

describe("oldStepsToUiSteps", () => {
  it("maps action steps to stepType 0 with opeKey/opeValue", () => {
    const steps = [{ action: "click", selector: "#btn", value: "", description: "点按钮" }];
    expect(oldStepsToUiSteps(steps)).toEqual([
      { stepType: 0, opeKey: "click", opeValue: { selector: "#btn", value: "" }, description: "点按钮" },
    ]);
  });

  it("maps fill/select/hover/check/uncheck/scroll/navigate to stepType 0", () => {
    const out = oldStepsToUiSteps([
      { action: "fill", selector: ".a", value: "hi" },
      { action: "navigate", selector: "", value: "/home" },
    ]);
    expect(out[0]).toEqual({ stepType: 0, opeKey: "fill", opeValue: { selector: ".a", value: "hi" }, description: "" });
    expect(out[1]).toEqual({ stepType: 0, opeKey: "navigate", opeValue: { selector: "", value: "/home" }, description: "" });
  });

  it("maps assert to stepType 1", () => {
    const out = oldStepsToUiSteps([{ action: "assert", selector: ".t", value: "文本" }]);
    expect(out).toEqual([{ stepType: 1, opeKey: "assert", opeValue: { selector: ".t", value: "文本" }, description: "" }]);
  });

  it("maps wait to opeValue.ms with numeric fallback 1000", () => {
    const out = oldStepsToUiSteps([{ action: "wait", value: "2500" }, { action: "wait", value: "" }]);
    expect(out[0]).toEqual({ stepType: 0, opeKey: "wait", opeValue: { ms: 2500 }, description: "" });
    expect(out[1]).toEqual({ stepType: 0, opeKey: "wait", opeValue: { ms: 1000 }, description: "" });
  });

  it("maps unknown action to stepType 5 with empty opeValue", () => {
    const out = oldStepsToUiSteps([{ action: "frobnicate", selector: "x", value: "y" }]);
    expect(out).toEqual([{ stepType: 5, opeKey: "frobnicate", opeValue: {}, description: "" }]);
  });
});

describe("oldElementToUiElement", () => {
  it("maps selector_type directly for css/xpath/text/role", () => {
    for (const t of ["css", "xpath", "text", "role"]) {
      expect(oldElementToUiElement({ selector: "sel", selector_type: t })).toEqual({
        locatorType: t,
        locatorValue: "sel",
      });
    }
  });

  it("normalizes unknown selector_type to css", () => {
    expect(oldElementToUiElement({ selector: "sel", selector_type: "weird" })).toEqual({
      locatorType: "css",
      locatorValue: "sel",
    });
    expect(oldElementToUiElement({ selector: "sel", selector_type: "" })).toEqual({
      locatorType: "css",
      locatorValue: "sel",
    });
  });
});
