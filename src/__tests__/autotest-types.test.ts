import { describe, it, expect } from "vitest";
import type {
  Project, ApiModule, UiModule, InterfaceData, Actuator,
  ApiInterface, ApiTestcase, UiPage, UiElement, UiPageSteps, UiTestcase,
} from "../types/autotest";

describe("autotest types", () => {
  it("compile-time shapes are usable", () => {
    const base = { projectId: "p1", sourceId: "", sourceTable: "", createdAt: "", updatedAt: "" };
    const p: Project = { ...base, id: "p1", name: "默认项目", description: "" };
    const step: InterfaceData = {
      method: "GET", url: "/api", headers: [], params: [], body: {},
      extract: [], variables: {}, validators: [], setupHooks: [], teardownHooks: [], fileIds: [],
    };
    const a: Actuator = {
      ...base, id: "a1", name: "local", supportedBrowsers: ["chromium"], defaultBrowser: "chromium",
      supportsHeaded: true, supportsHeadless: true, maxSlots: 2, busySlots: 0,
      isOpen: true, version: "1", labels: [], os: "win32", lastHeartbeat: "",
    };
    expect([p, step, a]).toHaveLength(3);
  });

  it("entity base carries backfill fields", () => {
    const base = { projectId: "p1", sourceId: "", sourceTable: "", createdAt: "", updatedAt: "" };
    const iface: ApiInterface = {
      ...base, id: "i1", moduleId: "", name: "login", type: "http", method: "POST", url: "/api/login",
      headers: "[]", params: "[]", pathParams: "[]", body: "{}", sqlMethod: "", sql: "", sqlParams: "[]",
      sqlSize: 0, status: "自测中", constraints: "{}", fileIds: [],
      setupHooks: [], teardownHooks: [], variables: {}, validators: [], extract: {}, extractMeta: {},
    };
    const tc: ApiTestcase = {
      ...base, id: "t1", groupId: "", name: "case", description: "", priority: "P2", config: "{}", tags: [], fileIds: [],
    };
    expect(iface.name).toBe("login");
    expect(tc.priority).toBe("P2");
  });

  it("ui entities cover locator, page steps and case", () => {
    const base = { projectId: "p1", sourceId: "", sourceTable: "", createdAt: "", updatedAt: "" };
    const page: UiPage = { ...base, id: "pg1", moduleId: "", name: "首页", url: "/", description: "" };
    const el: UiElement = {
      ...base, id: "e1", pageId: "pg1", name: "登录按钮", locatorType: "css", locatorValue: "#login",
      locatorIndex: 0, backup1Type: "", backup1Value: "", backup1Index: 0,
      backup2Type: "", backup2Value: "", backup2Index: 0,
      waitTime: 0, isIframe: false, iframeLocator: "", description: "",
    };
    const ps: UiPageSteps = {
      ...base, id: "ps1", pageId: "pg1", moduleId: "", name: "登录", description: "", runFlow: "", flowData: "{}",
      authStateId: "", fileIds: [], status: 0,
    };
    const uc: UiTestcase = {
      ...base, id: "uc1", moduleId: "", envConfigId: "", name: "登录用例", description: "", level: "P2", status: "draft",
      frontCustom: "{}", frontSql: "{}", posteriorSql: "{}", parametrize: [], caseFlow: "", fileIds: [],
    };
    expect([page, el, ps, uc].map((x) => x.id)).toEqual(["pg1", "e1", "ps1", "uc1"]);
  });
});
