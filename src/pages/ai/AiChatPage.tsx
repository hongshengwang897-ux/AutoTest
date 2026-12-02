import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, Trash2, Send, RefreshCw, MessageSquare } from "lucide-react";
import { wharttestService } from "@/api/services";
import { confirmAction } from "@/components/ConfirmDialog";
import { toast } from "@/components/ui/Toast";
import { Button, TextArea } from "@/components/ui/Form";
import type { ChatSession } from "@/types/wharttest";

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

/** SP4：AI 对话页 — 左侧会话列表 + 右侧消息流 + 底部输入框 */
export default function AiChatPage({ projectId }: { projectId: string }) {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeId, setActiveId] = useState("");
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [tokensUsed, setTokensUsed] = useState<number | null>(null);
  const inputCardRef = useRef<HTMLDivElement>(null);

  const resetInputHeight = () => {
    const ta = inputCardRef.current?.querySelector("textarea");
    if (ta) ta.style.height = "auto";
  };

  const autoResize = (el: HTMLTextAreaElement) => {
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
  };

  const loadSessions = useCallback(async () => {
    const res = await wharttestService.aiSessions.list({ projectId });
    if (!res.ok) { toast.error(res.error || "加载会话失败"); return; }
    const items = res.data?.items || [];
    setSessions(items);
    setActiveId((prev) => prev || items[0]?.id || "");
  }, [projectId]);

  const loadMessages = useCallback(async (sessionId: string) => {
    if (!sessionId) { setMessages([]); return; }
    const res = await wharttestService.aiSessionMessages(sessionId);
    if (!res.ok) { toast.error(res.error || "加载消息失败"); return; }
    setMessages(res.data?.items || []);
  }, []);

  useEffect(() => { setActiveId(""); setTokensUsed(null); void loadSessions(); }, [loadSessions]);
  useEffect(() => { setTokensUsed(null); void loadMessages(activeId); }, [activeId, loadMessages]);

  const createSession = async () => {
    const res = await wharttestService.aiSessions.create({ projectId, title: "新会话", moduleKey: "chat" });
    if (!res.ok) { toast.error(res.error || "创建会话失败"); return; }
    setActiveId(res.data.id);
    void loadSessions();
  };

  const removeSession = async (session: ChatSession) => {
    if (!await confirmAction({ title: "删除会话？", message: `即将删除“${session.title || session.id}”及其全部消息。`, confirmLabel: "确认删除" })) return;
    const res = await wharttestService.aiSessions.remove(session.id);
    if (!res.ok) { toast.error(res.error || "删除失败"); return; }
    toast.success("会话已删除");
    if (activeId === session.id) setActiveId("");
    void loadSessions();
  };

  const send = async () => {
    const text = input.trim();
    if (!text) return;
    let sessionId = activeId;
    if (!sessionId) {
      const created = await wharttestService.aiSessions.create({ projectId, title: text.slice(0, 20), moduleKey: "chat" });
      if (!created.ok) { toast.error(created.error || "创建会话失败"); return; }
      sessionId = created.data.id;
      setActiveId(sessionId);
      void loadSessions();
    }
    setSending(true);
    setTokensUsed(null);
    const res = await wharttestService.aiChat(sessionId, text);
    setSending(false);
    if (!res.ok) {
      if (String(res.error || "").includes("未配置")) toast.warning("请先在「AI 配置」中添加并启用 LLM 配置");
      else toast.error(res.error || "发送失败");
      void loadMessages(sessionId);
      return;
    }
    setInput("");
    resetInputHeight();
    setTokensUsed(res.data?.tokensUsed ?? 0);
    void loadMessages(sessionId);
  };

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
              <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-70" />
              <span className="flex-1 truncate">{s.title || "未命名会话"}</span>
              <button onClick={(e) => { e.stopPropagation(); void removeSession(s); }} className="hidden group-hover:block p-0.5 text-text-tertiary hover:text-danger transition-colors"><Trash2 className="w-3 h-3" /></button>
            </div>
          ))}
          {sessions.length === 0 && <div className="py-6 text-center text-xs text-text-tertiary">暂无会话，点击 + 新建</div>}
        </div>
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
          {messages.length === 0 && (
            <div className="h-full flex flex-col items-center justify-center text-center gap-2 py-10">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-bg-elevated border border-border/60">
                <MessageSquare className="w-7 h-7 text-text-tertiary/60" />
              </div>
              <div className="text-sm text-text-secondary">开始新的对话</div>
              <div className="text-xs text-text-tertiary">{activeId ? "在下方输入你的第一个问题吧" : "选择左侧会话，或点击 + 新建一个"}</div>
            </div>
          )}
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
              <Send className="w-3.5 h-3.5" /> {sending ? "发送中…" : "发送"}
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
