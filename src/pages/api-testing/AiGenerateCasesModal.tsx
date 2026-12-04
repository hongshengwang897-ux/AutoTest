import { useEffect, useMemo, useState } from "react";
import { ChevronRight, Loader2, Search } from "lucide-react";
import Modal from "@/components/ui/Modal";
import { Button, TextArea } from "@/components/ui/Form";
import { toast } from "@/components/ui/Toast";
import { autotestService } from "@/api/services";
import type { ApiInterface, ApiModule } from "@/types/autotest";

interface AiGenerateCasesModalProps {
  open: boolean;
  projectId: string;
  onClose: () => void;
  onGenerated: () => void;
}

interface ModuleNode {
  id: string;
  name: string;
  children: ModuleNode[];
}

/** AI 批量生成接口测试用例（对齐 WHartTest：生成范围 / 接口树多选 / 登录前置 / 业务描述） */
export default function AiGenerateCasesModal({ open, projectId, onClose, onGenerated }: AiGenerateCasesModalProps) {
  const [scopes, setScopes] = useState<{ basic: boolean; params: boolean }>({ basic: true, params: false });
  const [interfaces, setInterfaces] = useState<ApiInterface[]>([]);
  const [modules, setModules] = useState<ApiModule[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [keyword, setKeyword] = useState("");
  const [loginInterfaceId, setLoginInterfaceId] = useState("");
  const [business, setBusiness] = useState("");
  const [generating, setGenerating] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    void (async () => {
      const [ifaceRes, modRes] = await Promise.all([
        autotestService.apiInterfaces.list({ projectId }),
        autotestService.apiModules.list({ projectId }),
      ]);
      if (ifaceRes.ok) setInterfaces(ifaceRes.data?.items || []);
      if (modRes.ok) setModules(modRes.data.items);
      setLoading(false);
    })();
  }, [open, projectId]);

  /** 扁平模块 → 树 */
  const tree = useMemo<ModuleNode[]>(() => {
    const map = new Map<string, ModuleNode>();
    modules.forEach((m) => map.set(m.id, { id: m.id, name: m.name, children: [] }));
    const roots: ModuleNode[] = [];
    modules.forEach((m) => {
      const node = map.get(m.id)!;
      const parent = m.parentId ? map.get(m.parentId) : undefined;
      if (parent && parent.id !== node.id) parent.children.push(node);
      else roots.push(node);
    });
    return roots;
  }, [modules]);

  const kw = keyword.trim().toLowerCase();
  const filteredInterfaces = useMemo(
    () => (kw ? interfaces.filter((i) => i.name.toLowerCase().includes(kw) || String(i.url || "").toLowerCase().includes(kw)) : interfaces),
    [interfaces, kw],
  );
  const nodesWithIfaces = useMemo(() => {
    const ids = new Set(filteredInterfaces.map((i) => i.moduleId).filter(Boolean));
    return tree.filter((n) => ids.has(n.id) || n.children.some((c) => ids.has(c.id)));
  }, [tree, filteredInterfaces]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const toggleModule = (node: ModuleNode) => {
    const ids = filteredInterfaces.filter((i) => i.moduleId === node.id || node.children.some((c) => c.id === i.moduleId)).map((i) => i.id);
    const allSelected = ids.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (allSelected ? next.delete(id) : next.add(id)));
      return next;
    });
  };

  const submit = async () => {
    if (!selectedIds.size) { toast.warning("请至少选择一个接口"); return; }
    if (!scopes.basic && !scopes.params) { toast.warning("请至少勾选一种生成范围"); return; }
    setGenerating(true);
    try {
      const scopeList: Array<"basic" | "params"> = [];
      if (scopes.basic) scopeList.push("basic");
      if (scopes.params) scopeList.push("params");
      const res = await autotestService.generateApiCasesBatch({
        projectId,
        interfaceIds: [...selectedIds],
        scopes: scopeList,
        loginInterfaceId: loginInterfaceId || undefined,
        businessDescription: business.trim() || undefined,
      }, { timeout: 600000 });
      if (!res.ok) { toast.error(res.error || "批量生成失败"); return; }
      const d = res.data;
      toast.success(`已生成 ${d.created} 条接口用例${d.failures?.length ? `（${d.failures.length} 个接口失败）` : ""}`);
      if (d.failures?.length) toast.info(d.failures.slice(0, 3).map((f) => `${f.interfaceName}: ${f.error}`).join("；"));
      onGenerated();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "批量生成失败");
    } finally {
      setGenerating(false);
    }
  };

  const renderNode = (node: ModuleNode): React.ReactNode => {
    const isOpen = expanded.has(node.id);
    const nodeIfaces = filteredInterfaces.filter((i) => i.moduleId === node.id);
    return (
      <div key={node.id}>
        <div className="flex items-center gap-1.5 py-1">
          <button type="button" onClick={() => setExpanded((prev) => { const n = new Set(prev); if (n.has(node.id)) n.delete(node.id); else n.add(node.id); return n; })}
            className={`flex h-5 w-5 items-center justify-center text-text-tertiary ${node.children.length ? "" : "opacity-0"}`}>
            <ChevronRight className={`h-3.5 w-3.5 transition-transform ${isOpen ? "rotate-90" : ""}`} />
          </button>
          <input type="checkbox" className="accent-accent"
            checked={nodeIfaces.length > 0 && nodeIfaces.every((i) => selectedIds.has(i.id))}
            onChange={() => toggleModule(node)} />
          <button type="button" onClick={() => setExpanded((prev) => { const n = new Set(prev); if (n.has(node.id)) n.delete(node.id); else n.add(node.id); return n; })}
            className="text-xs font-medium text-text">{node.name}</button>
        </div>
        {isOpen && (
          <div className="ml-6">
            {nodeIfaces.map((i) => (
              <label key={i.id} className="flex items-center gap-1.5 py-1 text-xs text-text-secondary cursor-pointer">
                <input type="checkbox" className="accent-accent" checked={selectedIds.has(i.id)} onChange={() => toggleSelect(i.id)} />
                <span className="rounded bg-bg-elevated px-1 py-0.5 text-[10px] font-medium text-text-tertiary">{i.method}</span>
                <span className="truncate">{i.name}</span>
              </label>
            ))}
            {node.children.map(renderNode)}
          </div>
        )}
      </div>
    );
  };

  return (
    <Modal open={open} title="AI 生成接口测试用例" onClose={() => { if (!generating) onClose(); }} width="max-w-2xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={generating}>取消</Button>
          <Button onClick={() => void submit()} loading={generating} disabled={loading}>确定</Button>
        </>
      }>
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <span className="w-20 shrink-0 text-xs text-text-secondary">当前项目</span>
          <span className="text-xs text-text-tertiary">{projectId}</span>
        </div>
        <div className="flex items-start gap-3">
          <span className="w-20 shrink-0 pt-1 text-xs text-text-secondary"><span className="text-danger">*</span> 生成范围</span>
          <div className="flex items-center gap-6">
            <label className="flex items-center gap-1.5 text-xs text-text cursor-pointer">
              <input type="checkbox" className="accent-accent" checked={scopes.basic} onChange={(e) => setScopes({ ...scopes, basic: e.target.checked })} />
              基本功能验证
            </label>
            <label className="flex items-center gap-1.5 text-xs text-text cursor-pointer">
              <input type="checkbox" className="accent-accent" checked={scopes.params} onChange={(e) => setScopes({ ...scopes, params: e.target.checked })} />
              参数验证
            </label>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <span className="w-20 shrink-0 pt-2 text-xs text-text-secondary"><span className="text-danger">*</span> 选择接口</span>
          <div className="flex-1 rounded-lg border border-border/60">
            <div className="flex items-center gap-2 border-b border-border/60 px-3 py-2">
              <Search className="h-3.5 w-3.5 text-text-tertiary" />
              <input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="搜索接口名称 / 路径"
                className="w-full bg-transparent text-xs text-text outline-none placeholder:text-text-tertiary" />
            </div>
            <div className="max-h-64 overflow-y-auto px-3 py-2">
              {loading ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-text-tertiary"><Loader2 className="h-4 w-4 animate-spin" /> 加载中…</div>
              ) : nodesWithIfaces.length === 0 ? (
                <div className="py-8 text-center text-xs text-text-tertiary">暂无接口，请先在接口管理中导入</div>
              ) : nodesWithIfaces.map(renderNode)}
            </div>
            <div className="border-t border-border/60 px-3 py-2 text-[11px] text-text-tertiary">已选 {selectedIds.size} 个接口</div>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <span className="w-20 shrink-0 pt-2 text-xs text-text-secondary">登录接口</span>
          <div className="flex-1">
            <select value={loginInterfaceId} onChange={(e) => setLoginInterfaceId(e.target.value)}
              className="w-full max-w-sm rounded-md border border-border/60 bg-bg-elevated px-2.5 py-1.5 text-xs text-text outline-none focus:border-accent">
              <option value="">请选择登录接口（可选）</option>
              {interfaces.map((i) => <option key={i.id} value={i.id}>[{i.method}] {i.name}</option>)}
            </select>
            <div className="mt-1 text-[11px] text-text-tertiary">可选。作为鉴权用例的登录前置步骤。</div>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <span className="w-20 shrink-0 pt-2 text-xs text-text-secondary">业务描述</span>
          <TextArea rows={4} value={business} onChange={(e) => setBusiness(e.target.value)}
            placeholder={'可选。描述业务规则、状态前置、条件流转、依赖关系等，如"金额>50万流转A审核"'} className="flex-1" />
        </div>
      </div>
    </Modal>
  );
}
