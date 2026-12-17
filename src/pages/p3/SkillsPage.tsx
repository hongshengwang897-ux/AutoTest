/**
 * Skill 沙箱页 — Skill 管理（创建/ZIP 导入）+ 沙箱执行（启动器白名单/无 shell/超时）
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, Trash2, Play, Upload, RefreshCw } from "lucide-react";
import { skillService } from "@/api/services";
import { confirmAction } from "@/components/ConfirmDialog";
import { toast } from "@/components/ui/Toast";
import Modal from "@/components/ui/Modal";
import DataTable, { Tag, TextAction, type Column } from "@/components/ui/DataTable";
import { Field, Button, PageHeader, TextInput } from "@/components/ui/Form";
import type { Skill, SkillExecution } from "@/types/p3";

export default function SkillsPage({ projectId }: { projectId: string }) {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [execFor, setExecFor] = useState<Skill | null>(null);
  const [command, setCommand] = useState(""); const [running, setRunning] = useState(false);
  const [result, setResult] = useState<SkillExecution | null>(null);
  const [importing, setImporting] = useState(false);
  const cancelRef = useRef(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [skillName, setSkillName] = useState(""); const [skillDesc, setSkillDesc] = useState(""); const [skillContent, setSkillContent] = useState("");
  const zipInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const res = await skillService.list(projectId);
      if (res.ok) setSkills(res.data.items || []);
      else {
        setSkills([]);
        setLoadError(res.error || "加载 Skill 失败");
        toast.error(res.error || "加载 Skill 失败");
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "加载 Skill 失败";
      setSkills([]);
      setLoadError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [projectId]);
  useEffect(() => { void load(); }, [load]);
  // 切换项目时清理本地执行状态，避免旧项目残留
  useEffect(() => {
    setExecFor(null);
    setResult(null);
    setRunning(false);
    setCreateOpen(false);
  }, [projectId]);
  // 卸载兜底：停止执行轮询，避免卸载后仍 setRunning/setResult
  useEffect(() => () => { cancelRef.current = true; }, []);

  const createByContent = async () => {
    if (!skillContent.trim()) { toast.error("请粘贴 SKILL.md 内容"); return; }
    const res = await skillService.createByContent(projectId, { name: skillName || undefined, description: skillDesc || undefined, skillContent });
    if (!res.ok) { toast.error(res.error || "创建失败"); return; }
    toast.success("Skill 已创建"); setCreateOpen(false); setSkillName(""); setSkillDesc(""); setSkillContent("");
    void load();
  };

  const importZip = async (file: File) => {
    if (importing) return;
    setImporting(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(",")[1] || "");
        r.onerror = () => reject(new Error("读取文件失败"));
        r.readAsDataURL(file);
      });
      const res = await skillService.createByZip(projectId, base64);
      if (!res.ok) { toast.error(res.error || "导入失败"); return; }
      toast.success(`Skill 已导入：${res.data.name}`);
      void load();
    } finally {
      setImporting(false);
    }
  };

  const doDelete = async (skill: Skill) => {
    if (!(await confirmAction({ title: "删除 Skill？", message: `将永久删除「${skill.name}」及其目录。`, confirmLabel: "确认删除" }))) return;
    const res = await skillService.remove(skill.id);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("已删除"); void load();
  };

  const doExecute = async () => {
    if (!execFor || !command.trim()) { toast.error("请输入执行命令"); return; }
    cancelRef.current = false;
    setRunning(true); setResult(null);
    const res = await skillService.execute(projectId, execFor.id, command);
    if (!res.ok) { setRunning(false); toast.error(res.error || "提交失败"); return; }
    // 轮询执行结果（可取消：关闭弹窗/卸载后停止）
    const execId = res.data.executionId;
    let done = false;
    for (let i = 0; i < 60 && !done; i++) {
      if (cancelRef.current) { setRunning(false); return; }
      await new Promise((r) => setTimeout(r, 1000));
      if (cancelRef.current) { setRunning(false); return; }
      const r2 = await skillService.execution(execId);
      if (r2.ok && !["pending", "running"].includes(r2.data.status)) { setResult(r2.data); done = true; }
    }
    setRunning(false);
    if (!done) toast.error("执行超时未返回");
  };

  const columns: Column<Skill>[] = [
    { key: "name", title: "Skill 名称", render: (r) => <span className="font-medium text-text">{r.name}</span> },
    { key: "description", title: "描述", render: (r) => <span className="text-xs text-text-tertiary line-clamp-1">{r.description || "—"}</span> },
    { key: "hasEntryScript", title: "入口脚本", align: "center", render: (r) => <Tag color={r.hasEntryScript ? "green" : "gray"}>{r.hasEntryScript ? "有" : "无"}</Tag> },
    { key: "isActive", title: "状态", align: "center", render: (r) => <Tag color={r.isActive ? "green" : "gray"}>{r.isActive ? "启用" : "停用"}</Tag> },
    { key: "createdAt", title: "创建时间", render: (r) => <span className="text-xs text-text-tertiary">{r.createdAt.slice(0, 16).replace("T", " ")}</span> },
  ];

  return (
    <div className="space-y-4">
      <PageHeader title="Skill 沙箱" count={skills.length}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="secondary" loading={importing} onClick={() => zipInputRef.current?.click()}><Upload className="w-3.5 h-3.5" /> 导入 ZIP</Button>
            <Button variant="secondary" onClick={() => void load()}><RefreshCw className="w-3.5 h-3.5" /></Button>
            <Button onClick={() => setCreateOpen(true)}><Plus className="w-3.5 h-3.5" /> 新建 Skill</Button>
          </div>
        } />
      <div className="rounded-lg border border-border/60 bg-bg-elevated/30 px-3 py-2 text-xs text-text-tertiary">
        执行护栏：仅允许 python/node/npx 启动器（白名单）；拒绝内联代码（-c/-e）与运行期装包；不经 shell 解释命令；剥离平台机密的环境变量白名单；超时整组回收。命令示例：<code className="text-accent">python main.py</code>
      </div>
      {loadError && !skills.length ? (
        <div className="space-y-2 rounded-lg border border-border/60 bg-bg-card p-8 text-center">
          <div className="text-xs text-danger">{loadError}</div>
          <Button variant="secondary" onClick={() => void load()}>重试</Button>
        </div>
      ) : (
      <DataTable columns={columns} rows={skills} loading={loading} emptyText="暂无 Skill" emptyHint="新建或导入 ZIP 添加 Skill"
        rowActions={(skill) => (
          <>
            <TextAction icon={<Play className="w-3.5 h-3.5" />} label="执行" onClick={() => { setExecFor(skill); setCommand(skill.entryScript ? `python ${skill.entryScript.split(/[\\/]/).pop()}` : ""); setResult(null); }} />
            <TextAction icon={<Trash2 className="w-3.5 h-3.5" />} label="删除" danger onClick={() => void doDelete(skill)} />
          </>
        )} />
      )}

      <input ref={zipInputRef} type="file" accept=".zip" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importZip(f); e.target.value = ""; }} />

      {/* 新建 */}
      <Modal open={createOpen} title="新建 Skill" onClose={() => setCreateOpen(false)} width="max-w-2xl"
        footer={<><Button variant="secondary" onClick={() => setCreateOpen(false)}>取消</Button><Button onClick={() => void createByContent()}>创建</Button></>}>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="名称（可选，默认取 frontmatter）"><TextInput value={skillName} onChange={(e) => setSkillName(e.target.value)} /></Field>
            <Field label="描述（可选）"><TextInput value={skillDesc} onChange={(e) => setSkillDesc(e.target.value)} /></Field>
          </div>
          <Field label="SKILL.md 内容" hint="支持 YAML frontmatter（name/description）">
            <textarea value={skillContent} onChange={(e) => setSkillContent(e.target.value)} rows={12} className="input w-full font-mono text-xs" placeholder={"---\nname: my-skill\ndescription: 做什么\n---\n# 步骤…"} />
          </Field>
        </div>
      </Modal>

      {/* 执行 */}
      <Modal open={!!execFor} title={`沙箱执行：${execFor?.name || ""}`} onClose={() => { cancelRef.current = true; setExecFor(null); setResult(null); }} width="max-w-2xl"
        footer={<><Button variant="secondary" onClick={() => { cancelRef.current = true; setExecFor(null); setResult(null); }}>关闭</Button><Button onClick={() => void doExecute()} loading={running}>执行</Button></>}>
        <div className="space-y-3">
          <Field label="执行命令" hint="仅 python/node/npx；命令在 Skill 目录内执行">
            <TextInput value={command} onChange={(e) => setCommand(e.target.value)} placeholder="python main.py" />
          </Field>
          {result && (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs">
                <Tag color={result.status === "completed" ? "green" : result.status === "timeout" ? "orange" : result.status === "failed" ? "red" : "blue"}>{result.status}</Tag>
                <span className="text-text-tertiary">退出码 {result.exitCode ?? "—"} · 耗时 {result.duration}ms</span>
              </div>
              {result.errorMessage && <div className="rounded bg-orange/10 p-2 text-xs text-orange">{result.errorMessage}</div>}
              {result.stdout && <div><div className="mb-1 text-xs font-medium text-text-secondary">stdout</div><pre className="max-h-48 overflow-auto rounded bg-bg-elevated p-2 text-xs">{result.stdout}</pre></div>}
              {result.stderr && <div><div className="mb-1 text-xs font-medium text-text-secondary">stderr</div><pre className="max-h-32 overflow-auto rounded bg-bg-elevated p-2 text-xs text-red">{result.stderr}</pre></div>}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
