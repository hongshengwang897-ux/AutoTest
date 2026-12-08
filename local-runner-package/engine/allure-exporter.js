import { randomUUID } from "node:crypto";
/**
 * 将 AutoTest 执行结果转换为 Allure 兼容格式
 * 输出标准 JSON 文件，可直接导入 Allure Dashboard 或 allure-docker
 */
export function convertToAllure(results) {
    const testCases = [];
    const containers = [];
    const suiteGroups = new Map();
    for (const result of results) {
        convertSingleResult(result, { testCases, containers, suiteGroups });
    }
    const suites = buildSuiteList(suiteGroups);
    return { testCases, suites, containers };
}

// ---- 单条结果转换 ----

/** 解析结果的开始/结束时间戳（缺省 endTime 时按 start+duration 推算） */
function resolveResultTimestamps(result) {
    const startTs = result.startTime ? Date.parse(result.startTime) : 0;
    const stopTs = result.endTime ? Date.parse(result.endTime) : (startTs + (result.duration || 0));
    return { startTs, stopTs };
}

/** 按 caseGroupName 登记用例 UUID 的 suite 分组（未分组归入「未分组」），返回分组名 */
function registerSuiteGroup(suiteGroups, result, tcUuid) {
    const groupKey = result.caseGroupName || "未分组";
    if (!suiteGroups.has(groupKey)) {
        suiteGroups.set(groupKey, []);
    }
    suiteGroups.get(groupKey).push(tcUuid);
    return groupKey;
}

/** 组装 Allure labels（固定 testClass/testMethod + 可选 environment/browser/tag/suite） */
function buildAllureLabels(result) {
    const labels = [
        { name: "testClass", value: "AutoTest" },
        { name: "testMethod", value: result.caseName || "Unnamed" },
    ];
    if (result.environment)
        labels.push({ name: "environment", value: result.environment });
    if (result.browser)
        labels.push({ name: "browser", value: result.browser });
    for (const tag of result.tags || [])
        labels.push({ name: "tag", value: tag });
    if (result.caseId)
        labels.push({ name: "suite", value: result.caseId });
    return labels;
}

/** AutoTest 状态 → Allure 状态映射表（键值与原实现一致） */
const ALLURE_STATUS_MAP = {
    pass: "passed", success: "passed",
    fail: "failed", failed: "failed", error: "failed",
    skip: "skipped", timeout: "broken",
};

/** 查询 Allure 状态（未知状态返回 unknown） */
function resolveAllureStatus(status) {
    return ALLURE_STATUS_MAP[status] || "unknown";
}

/** 组装状态详情（有错误信息时截断到 500 字符并标记 flaky） */
function buildStatusDetails(result) {
    const statusDetails = {};
    if (result.error) {
        statusDetails.message = result.error.slice(0, 500);
        statusDetails.flavor = "flaky";
    }
    return statusDetails;
}

/** 将步骤列表转换为 Allure steps（无步骤时返回空数组） */
function convertResultSteps(steps, startTs) {
    return (steps || []).map((step) => {
        const stepStart = startTs + (step.duration || 0) * 0;
        return {
            name: `[${step.action}] ${step.selector || "unknown"}`,
            status: ALLURE_STATUS_MAP[step.status] || "unknown",
            stage: "finished",
            actions: [],
            arguments: step.selector ? [{ name: "selector", value: step.selector }] : [],
            attachments: [],
            steps: [],
            start: stepStart,
            stop: stepStart + step.duration,
            duration: step.duration,
            statusDetails: {},
        };
    });
}

/** 生成 historyId（有 caseId 时用 crc32，否则 "0"，与原实现一致） */
function resolveHistoryId(result) {
    return (result.caseId || "").length > 0 ? String(crc32(result.caseId || "")) : "0";
}

/** 组装单条 Allure test case 对象（字段与原实现一一对应） */
function buildTestCaseEntry(result, parts) {
    const { tcUuid, groupKey, labels, allureStatus, statusDetails, steps, startTs, stopTs } = parts;
    return {
        uuid: tcUuid,
        historyId: resolveHistoryId(result),
        name: result.caseName || "Unnamed Test",
        fullName: `AutoTest.${groupKey}.${result.caseName || "Unnamed"}`,
        suite: groupKey,
        subSuites: [],
        packages: ["AutoTest"],
        labels,
        links: result.executionId ? [{ name: "execution", url: `/reports/${result.executionId}`, type: "page" }] : [],
        categories: [
            { name: "auto", messageRegex: ".*" },
        ],
        steps,
        fixtures: [],
        behaviors: {
            epic: "AutoTest",
            features: [groupKey],
            stories: [result.caseName || ""],
        },
        testStage: "finished",
        start: startTs,
        stop: stopTs,
        duration: result.duration || (stopTs - startTs),
        status: allureStatus,
        statusDetails,
        description: `AutoTest execution: ${result.caseName || "unnamed"}`,
        descriptionHtml: `<p><strong>Case:</strong> ${escapeHtml(result.caseName || "unnamed")}</p>`,
        flaky: false,
        muted: false,
        parameter: [],
    };
}

/** 组装单条 Allure container 对象（beforeAfter 类型，关联用例 UUID） */
function buildContainerEntry(result, tcUuid, allureStatus, startTs, stopTs) {
    return {
        uuid: randomUUID(),
        name: `Execution: ${result.caseName || "unnamed"}`,
        type: "beforeAfter",
        cases: [tcUuid],
        children: [],
        befores: [],
        afters: [],
        status: allureStatus,
        start: startTs,
        stop: stopTs,
        duration: result.duration || (stopTs - startTs),
    };
}

/** 转换单条执行结果：生成 test case、追加容器并登记 suite 分组 */
function convertSingleResult(result, acc) {
    const { startTs, stopTs } = resolveResultTimestamps(result);
    const tcUuid = result.executionId || randomUUID();
    const groupKey = registerSuiteGroup(acc.suiteGroups, result, tcUuid);
    const labels = buildAllureLabels(result);
    const allureStatus = resolveAllureStatus(result.status);
    const statusDetails = buildStatusDetails(result);
    const steps = convertResultSteps(result.steps, startTs);
    acc.testCases.push(buildTestCaseEntry(result, { tcUuid, groupKey, labels, allureStatus, statusDetails, steps, startTs, stopTs }));
    acc.containers.push(buildContainerEntry(result, tcUuid, allureStatus, startTs, stopTs));
}

/** 将 suite 分组 Map 转换为 Allure suites 数组 */
function buildSuiteList(suiteGroups) {
    const suites = [];
    for (const [groupName, uuids] of suiteGroups) {
        suites.push({ name: groupName, children: uuids });
    }
    return suites;
}
function crc32(str) {
    let crc = 0xffffffff;
    for (let i = 0; i < str.length; i++) {
        crc ^= str.charCodeAt(i);
        for (let j = 0; j < 8; j++) {
            crc = (crc & 1) ? (0xedb88320 ^ (crc >>> 1)) : (crc >>> 1);
        }
    }
    return (crc ^ 0xffffffff) >>> 0;
}
function escapeHtml(text) {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
//# sourceMappingURL=allure-exporter.js.map
