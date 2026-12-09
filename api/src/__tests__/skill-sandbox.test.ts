/**
 * Skill 沙箱护栏测试 — 命令解析 / 启动器白名单 / 内联代码拒绝 / 装包拒绝 / 解析入口脚本
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseSkillCommand, validateSkillCommand, parseSkillDir, safeExtractZip, SkillGuardError } from "../autotest/skill-sandbox.js";

describe("parseSkillCommand 命令解析", () => {
  it("基本 argv 拆分", () => {
    const { argv } = parseSkillCommand("python main.py --flag value");
    expect(argv).toEqual(["python", "main.py", "--flag", "value"]);
  });

  it("NAME=VALUE 前缀提取为 env", () => {
    const { argv, envOverrides } = parseSkillCommand("FOO=bar python main.py");
    expect(argv).toEqual(["python", "main.py"]);
    expect(envOverrides.FOO).toBe("bar");
  });

  it("引号包裹的参数作为一个 token", () => {
    const { argv } = parseSkillCommand('python run.py "hello world"');
    expect(argv).toEqual(["python", "run.py", "hello world"]);
  });

  it("拒绝 shell 元字符", () => {
    expect(() => parseSkillCommand("python a.py && rm -rf /")).toThrow(SkillGuardError);
    expect(() => parseSkillCommand("python a.py | cat")).toThrow(SkillGuardError);
    expect(() => parseSkillCommand("python a.py > out")).toThrow(SkillGuardError);
  });

  it("拒绝未闭合引号", () => {
    expect(() => parseSkillCommand('python "abc')).toThrow(SkillGuardError);
  });

  it("空命令报错", () => {
    expect(() => parseSkillCommand("   ")).toThrow(SkillGuardError);
  });
});

describe("validateSkillCommand 执行护栏", () => {
  it("放行白名单启动器", () => {
    expect(() => validateSkillCommand(["python", "main.py"])).not.toThrow();
    expect(() => validateSkillCommand(["node", "index.js"])).not.toThrow();
  });

  it("拒绝非白名单启动器（rm/bash/curl）", () => {
    expect(() => validateSkillCommand(["rm", "-rf", "/"])).toThrow(SkillGuardError);
    expect(() => validateSkillCommand(["bash", "a.sh"])).toThrow(SkillGuardError);
    expect(() => validateSkillCommand(["curl", "http://x"])).toThrow(SkillGuardError);
  });

  it("拒绝内联代码执行（-c/-e）", () => {
    expect(() => validateSkillCommand(["python", "-c", "import os"])).toThrow(SkillGuardError);
    expect(() => validateSkillCommand(["node", "-e", "require('fs')"])).toThrow(SkillGuardError);
  });

  it("拒绝 npx（会联网下载并执行任意包，整体禁用）与 python -m 装包/文件服务", () => {
    // FIX-P1-B5：npx 任意包都会联网执行，从「仅拦 install 子命令」升级为整体拒绝
    expect(() => validateSkillCommand(["npx", "playwright-cli", "test"])).toThrow(SkillGuardError);
    expect(() => validateSkillCommand(["npx", "install", "lodash"])).toThrow(SkillGuardError);
    expect(() => validateSkillCommand(["python", "-m", "pip", "install", "requests"])).toThrow(SkillGuardError);
    expect(() => validateSkillCommand(["python", "-m", "http.server", "8000"])).toThrow(SkillGuardError);
  });

  it("空 argv 报错", () => {
    expect(() => validateSkillCommand([])).toThrow(SkillGuardError);
  });
});

describe("parseSkillDir SKILL.md 解析", () => {
  let dir: string;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "skill-"));
    fs.writeFileSync(path.join(dir, "SKILL.md"), "---\nname: demo-skill\ndescription: 一个测试 Skill\n---\n# 步骤\n执行动作。");
    fs.writeFileSync(path.join(dir, "main.py"), "print('hi')");
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("解析 frontmatter 与入口脚本", () => {
    const meta = parseSkillDir(dir);
    expect(meta.name).toBe("demo-skill");
    expect(meta.description).toBe("一个测试 Skill");
    expect(meta.entryScript).toContain("main.py");
  });

  it("无 SKILL.md 时用目录名兜底", () => {
    const d2 = fs.mkdtempSync(path.join(os.tmpdir(), "skill2-"));
    const meta = parseSkillDir(d2);
    expect(meta.name).toBe(path.basename(d2));
    expect(meta.entryScript).toBeNull();
    fs.rmSync(d2, { recursive: true, force: true });
  });

  it("目录不存在报错", () => {
    expect(() => parseSkillDir(path.join(os.tmpdir(), "no-such-dir-xyz"))).toThrow(SkillGuardError);
  });
});

describe("safeExtractZip 安全解压", () => {
  it("拒绝非 ZIP 数据", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zip-"));
    await expect(safeExtractZip(Buffer.from("not a zip"), dir)).rejects.toThrow();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
