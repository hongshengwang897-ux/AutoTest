import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, Trash2, Send, RefreshCw, MessageSquare, CheckSquare, Square, Coins } from "lucide-react";
import { autotestService } from "@/api/services";
import { confirmAction } from "@/components/ConfirmDialog";
import { toast } from "@/components/ui/Toast";
import { Button, TextArea } from "@/components/ui/Form";
import type { ChatSession } from "@/types/autotest";

interface MessageItem {
  id: string;
  role: string;
  content: string;
  createdAt: string;
}

const fmtTime = (s: string) => {
  const d = new Date(s);
  return isNaN(d.getTime()) ? "" : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
};

/** SP4：AI 会话页 — 左侧会话列表（多选批量删除 + token 累计）+ 右侧流式消息流 + 底部输入框 */
export default function AiChatPage({ projectId }: { projectId: string }) {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeId, setActiveId] = useState("");
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [tokensUsed, setTokensUsed] = useState<number | null>(null);
  const [usageTotals, setUsageTotals] = useState<{ total: number; requests: number } | null>(null);
  // 批量选择（选中 id 集合；空集合表示未进入多选模式）
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  // 流式渲染中的 AI 增量内容（空串表示无流式进行中）
  const [streamingText, setStreamingText] = useState("");
  const inputCardRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const resetInputHeight = () => {
    const ta = inputCardRef.current?.querySelector("textarea");
    if (ta) ta.style.height = "auto";
  };

  const autoResize = (el: HTMLTextAreaElement) => {
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
  };

  const loadSessions = useCallback(async () => {
    const res = await autotestService.aiSessions.list({ projectId });
    if (!res.ok) { toast.error(res.error || "加载会话失败"); return; }
    setSessions(res.data?.items || []);
    setActiveId((prev) => prev || res.data?.items?.[0]?.id || "");
  }, [projectId]);

  const loadMessages = useCallback(async (sessionId: string) => {
    if (!sessionId) { setMessages([]); return; }
    const res = await autotestService.aiSessionMessages(sessionId);
    if (!res.ok) { toast.error(res.error || "加载消息失败"); return; }
    setMessages(res.data?.items || []);
  }, []);

  const loadUsage = useCallback(async () => {
    const res = await autotestService.aiTokenUsage(projectId, 7);
    if (!res.ok) return;
    setUsageTotals({ total: res.data.totals?.total || 0, requests: res.data.totals?.requests || 0 });
  }, [projectId]);

  useEffect(() => { setActiveId(""); setTokensUsed(null); setSelectedIds(new Set()); void loadSessions(); void loadUsage(); }, [loadSessions, loadUsage]);
  useEffect(() => { setTokensUsed(null); void loadMessages(activeId); }, [activeId, loadMessages]);
  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, streamingText]);

  const createSession = async () => {
    const res = await autotestService.aiSessions.create({ projectId, title: "新会话", moduleKey: "chat" });
    if (!res.ok) { toast.error(res.error || "创建会话失败"); return; }
    setActiveId(res.data.id);
    void loadSessions();
  };

  const removeSession = async (session: ChatSession) => {
    if (!await confirmAction({ title: "删除会话？", message: `即将删除“${session.title || session.id}”及其全部消息。`, confirmLabel: "确认删除" })) return;
    const res = await autotestService.aiSessions.remove(session.id, projectId);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("会话已删除");
    if (activeId === session.id) setActiveId("");
    void loadSessions();
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((cur) => { const next = new Set(cur); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  };

  const batchDelete = async () => {
    if (!selectedIds.size) return;
    if (!await confirmAction({ title: "批量删除会话？", message: `即将删除选中的 ${selectedIds.size} 个会话及其全部消息。`, confirmLabel: "确认删除" })) return;
    const res = await autotestService.aiSessionsBatchDelete([...selectedIds], projectId);
    if (!res.ok) { toast.error(res.error || "批量删除失败"); return; }
    toast.success(`已删除 ${res.data.deleted} 个会话`);
    if (activeId && selectedIds.has(activeId)) setActiveId("");
    setSelectedIds(new Set());
    void loadSessions();
  };

  const send = async () => {
    const text = input.trim();
    if (!text || sending) return;
    let sessionId = activeId;
    if (!sessionId) {
      const created = await autotestService.aiSessions.create({ projectId, title: text.slice(0, 20), moduleKey: "chat" });
      if (!created.ok) { toast.error(created.error || "创建会话失败"); return; }
      sessionId = created.data.id;
      setActiveId(sessionId);
      void loadSessions();
    }
    setSending(true);
    setTokensUsed(null);
    setInput("");
    resetInputHeight();
    // 立即追加用户消息 + 空的 AI 流式气泡
    const nowStr = new Date().toISOString();
    setMessages((cur) => [...cur, { id: `local-${Date.now()}`, role: "human", content: text, createdAt: nowStr }]);
    setStreamingText("");
    try {
      const result = await autotestService.aiChatStream(sessionId, text, (delta) => {
        setStreamingText((cur) => cur + delta);
      });
      setTokensUsed(result.tokensUsed);
      setStreamingText("");
      await loadMessages(sessionId);
      void loadSessions();
      void loadUsage();
    } catch (err: any) {
      setStreamingText("");
      const message = String(err?.message || "发送失败");
      if (message.includes("未配置")) toast.warning("请先在「AI 配置」中添加并启用 LLM 配置");
      else toast.error(message);
      void loadMessages(sessionId);
    } finally {
      setSending(false);
    }
  };

  const batchMode = selectedIds.size > 0;

  return (
    <div className="h-full flex gap-3">
      <aside className="w-56 shrink-0 rounded-lg border border-border/60 bg-bg-card p-2 flex flex-col">
        <div className="flex items-center justify-between px-1 py-1">
          <span className="text-xs font-semibold text-text">会话 ({sessions.length})</span>
          <div className="flex gap-1">
            <button onClick={() => void loadSessions()} className="p-1 text-text-tertiary hover:text-accent transition-colors" title="刷新"><RefreshCw className="w-3.5 h-3.5" /></button>
            <button onClick={() => void createSession()} className="p-1 text-text-tertiary hover:text-accent transition-colors" title="新建会话"><Plus className="w-3.5 h-3.5" /></button>
          </div>
        </div>
        {batchMode && (
          <div className="mt-1 flex items-center gap-1.5 rounded-lg bg-accent/10 px-2 py-1.5 text-[11px] text-accent">
            <span>已选 {selectedIds.size}</span>
            <button className="ml-auto p-0.5 hover:text-danger" title="批量删除" onClick={() => void batchDelete()}><Trash2 className="w-3 h-3" /></button>
            <button className="p-0.5 hover:text-text" title="取消选择" onClick={() => setSelectedIds(new Set())}>×</button>
          </div>
        )}
        <div className="flex-1 overflow-auto mt-1 space-y-1">
          {sessions.map((s) => (
            <div
              key={s.id}
              onClick={() => setActiveId(s.id)}
              className={`group flex items-center gap-1.5 rounded-lg border px-2 py-1.5 cursor-pointer text-xs transition-colors ${
                activeId === s.id
                  ? "bg-accent/10 text-accent border-accent/30"
                  : "border-transparent text-text-secondary hover:bg-bg-elevated"
              }`}
            >
              <button
                onClick={(e) => { e.stopPropagation(); toggleSelect(s.id); }}
                className="shrink-0 text-text-tertiary hover:text-accent"
                title={selectedIds.has(s.id) ? "取消选择" : "选择（可批量删除）"}
              >
                {selectedIds.has(s.id) ? <CheckSquare className="w-3 h-3 text-accent" /> : <Square className="w-3 h-3 opacity-0 group-hover:opacity-60" />}
              </button>
              <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-70" />
              <span className="flex-1 truncate">{s.title || "未命名会话"}</span>
              {Number(s.tokenUsed) > 0 && <span className="shrink-0 text-[9px] text-text-tertiary">{s.tokenUsed}</span>}
              {!batchMode && <button onClick={(e) => { e.stopPropagation(); void removeSession(s); }} className="hidden group-hover:block p-0.5 text-text-tertiary hover:text-danger transition-colors"><Trash2 className="w-3 h-3" /></button>}
            </div>
          ))}
          {sessions.length === 0 && <div className="py-6 text-center text-xs text-text-tertiary">暂无会话，点击 + 新建</div>}
        </div>
        {usageTotals && (
          <div className="mt-1 flex items-center gap-1 rounded-lg bg-bg-elevated/60 px-2 py-1.5 text-[10px] text-text-tertiary" title="近 7 天全部 AI 消耗（含用例生成）">
            <Coins className="w-3 h-3" />
            <span>7 天 tokens：{usageTotals.total.toLocaleString()}</span>
            <span className="ml-auto">{usageTotals.requests} 次</span>
          </div>
        )}
      </aside>

      <section className="flex-1 min-w-0 flex flex-col rounded-lg border border-border/60 bg-bg-card">
        <div className="flex-1 min-h-0 overflow-auto p-3 space-y-3">
          {messages.map((m) => {
            const isHuman = m.role === "human";
            return (
              <div key={m.id} className={`flex flex-col ${isHuman ? "items-end" : "items-start"}`}>
                <div className={`max-w-[75%] whitespace-pre-wrap break-words px-3 py-2 text-xs leading-5 ${
                  isHuman
                    ? "bg-accent text-white rounded-2xl rounded-br-sm"
                    : "bg-bg-elevated border border-border/60 text-text rounded-2xl rounded-bl-sm"
                }`}>
                  {m.content}
                </div>
                {fmtTime(m.createdAt) && <div className="mt-0.5 text-[10px] text-text-tertiary">{fmtTime(m.createdAt)}</div>}
              </div>
            );
          })}
          {streamingText && (
            <div className="flex flex-col items-start">
              <div className="max-w-[75%] whitespace-pre-wrap break-words px-3 py-2 text-xs leading-5 bg-bg-elevated border border-border/60 text-text rounded-2xl rounded-bl-sm">
                {streamingText}
                <span className="ml-0.5 inline-block h-3 w-1.5 animate-pulse bg-accent align-middle" />
              </div>
              <div className="mt-0.5 text-[10px] text-text-tertiary">正在输入…</div>
            </div>
          )}
          {messages.length === 0 && !streamingText && (
            <div className="h-full flex flex-col items-center justify-center text-center gap-2 py-10">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-bg-elevated border border-border/60">
                <MessageSquare className="w-7 h-7 text-text-tertiary/60" />
              </div>
              <div className="text-sm text-text-secondary">开始新的对话</div>
              <div className="text-xs text-text-tertiary">{activeId ? "在下方输入你的第一个问题吧" : "选择左侧会话，或点击 + 新建一个"}</div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        <div className="border-t border-border/60 p-3 shrink-0">
          {tokensUsed !== null && <div className="text-right text-[10px] text-text-tertiary mb-1.5">本次消耗 tokens：{tokensUsed}</div>}
          <div ref={inputCardRef} className="rounded-xl border border-border/60 bg-bg-card p-3 flex items-end gap-2">
            <TextArea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onInput={(e) => autoResize(e.currentTarget)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); }
              }}
              rows={1}
              placeholder="输入消息，Enter 发送，Shift+Enter 换行"
              className="flex-1 resize-none"
            />
            <Button onClick={() => void send()} disabled={sending || !input.trim()} loading={sending}>
              <Send className="w-3.5 h-3.5" /> {sending ? "回复中…" : "发送"}
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
