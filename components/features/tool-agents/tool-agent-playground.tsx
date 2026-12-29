// ============================================================================
// FEATURE: Tool Agent Playground (Modern UI + Live Tool Execution Status)
// Connects with X-Stream-Events: 1 to show real-time Claude-style thinking
// verbs AND live tool execution pills (REST API, RAG docs, MCP servers).
// ============================================================================

"use client";

import { useState, useRef, useEffect } from "react";
import {
  Send,
  RotateCcw,
  User,
  Zap,
  Sparkles,
  Copy,
  Check,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ThinkingStatus,
  ToolExecutionTrace,
  TOOL_AGENT_THINKING_VERBS,
  type ToolStepItem,
} from "@/components/ui/thinking-status";
import { formatChatMarkdown } from "@/components/ui/chat-markdown";
import { cn } from "@/lib/utils";

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  toolSteps?: ToolStepItem[];
};

type Props = {
  serviceId: string;
  agentName: string;
  welcomeMessage: string;
  toolCount: number;
};

export function ToolAgentPlayground({ serviceId, agentName, welcomeMessage, toolCount }: Props) {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "initial",
      role: "assistant",
      content: welcomeMessage,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const [activeToolLabel, setActiveToolLabel] = useState<string | null>(null);
  const [liveToolSteps, setLiveToolSteps] = useState<ToolStepItem[]>([]);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading, liveToolSteps, activeToolLabel]);

  function autoResize() {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }

  function handleCopy(msg: Message) {
    navigator.clipboard.writeText(msg.content);
    setCopiedId(msg.id);
    setTimeout(() => setCopiedId(null), 1600);
  }

  async function sendText(rawText: string) {
    if (!rawText.trim() || loading) return;

    const userText = rawText.trim();
    const userMsg: Message = {
      id: Math.random().toString(36).substring(7),
      role: "user",
      content: userText,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    const assistantId = Math.random().toString(36).substring(7);
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    setLoading(true);
    setActiveToolLabel(null);
    setLiveToolSteps([]);

    try {
      const res = await fetch(`/api/chat/tool/${serviceId}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Stream-Events": "1",
        },
        body: JSON.stringify({ message: userText, sessionId }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setMessages((prev) => [
          ...prev,
          {
            id: assistantId,
            role: "assistant",
            content: `Error: ${data.error ?? "Failed to get response"}`,
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          },
        ]);
        return;
      }

      const returnedSessionId = res.headers.get("X-Session-Id");
      if (returnedSessionId) setSessionId(returnedSessionId);

      const isNdjson = res.headers.get("X-Stream-Format") === "ndjson";
      const timestamp = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

      const reader = res.body?.getReader();
      if (!reader) {
        const text = await res.text();
        setMessages((prev) => [
          ...prev,
          { id: assistantId, role: "assistant", content: text, timestamp },
        ]);
        return;
      }

      const decoder = new TextDecoder();
      let fullText = "";
      let messageAdded = false;
      let stepsSnapshot: ToolStepItem[] = [];
      let lineBuffer = "";

      const appendDelta = (delta: string) => {
        if (!delta) return;
        fullText += delta;
        if (!messageAdded) {
          messageAdded = true;
          setLoading(false);
          setActiveToolLabel(null);
          setMessages((prev) => [
            ...prev,
            {
              id: assistantId,
              role: "assistant",
              content: fullText,
              timestamp,
              toolSteps: stepsSnapshot.length > 0 ? [...stepsSnapshot] : undefined,
            },
          ]);
        } else {
          const textCopy = fullText;
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, content: textCopy } : m))
          );
        }
      };

      const processLine = (line: string) => {
        if (!line.trim()) return;
        try {
          const ev = JSON.parse(line);
          if (ev.type === "status") {
            if (ev.phase === "tool_start" || ev.type === "tool_start") {
              setActiveToolLabel(ev.label || `Calling ${ev.tool}…`);
              stepsSnapshot = [
                ...stepsSnapshot,
                {
                  tool: ev.tool,
                  kind: ev.kind || "api",
                  label: ev.label || ev.tool,
                  status: "running",
                },
              ];
              setLiveToolSteps([...stepsSnapshot]);
            } else if (ev.phase === "tool_done" || ev.type === "tool_done") {
              setActiveToolLabel(null);
              const idx = stepsSnapshot.findIndex(
                (s) => s.tool === ev.tool && s.status === "running"
              );
              if (idx !== -1) {
                stepsSnapshot = stepsSnapshot.map((s, i) =>
                  i === idx ? { ...s, status: ev.ok ? "done" : "error" } : s
                );
                setLiveToolSteps([...stepsSnapshot]);
              }
            } else if (ev.type === "thinking" && ev.label) {
              setActiveToolLabel(null);
            }
          } else if (ev.type === "delta" && typeof ev.text === "string") {
            appendDelta(ev.text);
          } else if (ev.type === "error") {
            appendDelta(ev.message || "Something went wrong.");
          }
        } catch {
          // Non-JSON line fallback
          appendDelta(line);
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });

        if (!isNdjson) {
          appendDelta(chunk);
          continue;
        }

        lineBuffer += chunk;
        const lines = lineBuffer.split("\n");
        lineBuffer = lines.pop() ?? "";
        for (const line of lines) processLine(line);
      }

      if (isNdjson && lineBuffer.trim()) {
        processLine(lineBuffer);
      }

      if (!messageAdded) {
        setMessages((prev) => [
          ...prev,
          {
            id: assistantId,
            role: "assistant",
            content: fullText || "I'm not sure how to respond to that.",
            timestamp,
            toolSteps: stepsSnapshot.length > 0 ? [...stepsSnapshot] : undefined,
          },
        ]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: assistantId,
          role: "assistant",
          content: "Network error occurred while communicating with the agent.",
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
    } finally {
      setLoading(false);
      setActiveToolLabel(null);
      setLiveToolSteps([]);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    sendText(input);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendText(input);
    }
  }

  function handleReset() {
    setSessionId(undefined);
    setActiveToolLabel(null);
    setLiveToolSteps([]);
    setMessages([
      {
        id: "initial",
        role: "assistant",
        content: welcomeMessage,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      },
    ]);
  }

  return (
    <div className="flex h-[680px] flex-col rounded-2xl border border-line/80 bg-surface shadow-elevate-md overflow-hidden">
      {/* ── Sleek Header ──────────────────────────────────── */}
      <div className="flex items-center justify-between border-b border-line/70 px-5 py-3.5 bg-gradient-to-r from-surface via-surface to-surface-hover/40 backdrop-blur-sm">
        <div className="flex items-center gap-3 min-w-0">
          <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-accent/20 to-accent-2/15 ring-1 ring-accent/30">
            <Zap size={17} className="text-accent" />
            <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-surface" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-sm font-semibold text-text">{agentName}</span>
              <span className="inline-flex items-center gap-1 rounded-full border border-accent/30 bg-accent/10 px-2 py-0.5 text-[10px] font-semibold text-accent">
                <Sparkles size={10} /> {toolCount} tool{toolCount !== 1 ? "s" : ""} active
              </span>
            </div>
            <p className="mt-0.5 text-[11px] font-mono text-muted">
              Live streaming &middot; Tool &amp; RAG execution tracing
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleReset}
          className="h-8 gap-1.5 rounded-full px-3 text-xs text-muted hover:text-text hover:bg-surface-hover"
        >
          <RotateCcw size={13} />
          New Chat
        </Button>
      </div>

      {/* ── Message Stream ────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto px-5 py-6 space-y-5 bg-gradient-to-b from-ink/30 via-transparent to-ink/20">
        {messages.map((m) => (
          <div
            key={m.id}
            className={cn(
              "group flex gap-3",
              m.role === "user" ? "ml-auto max-w-[82%] flex-row-reverse" : "mr-auto max-w-[88%]"
            )}
          >
            <div
              className={cn(
                "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs shadow-sm",
                m.role === "user"
                  ? "bg-gradient-to-br from-accent to-accent/80 text-ink font-bold"
                  : "bg-surface-hover border border-line text-accent"
              )}
            >
              {m.role === "user" ? <User size={14} /> : <Zap size={14} />}
            </div>

            <div className="min-w-0 space-y-1.5">
              {/* Tool execution trace shown above the final answer */}
              {m.role === "assistant" && m.toolSteps && m.toolSteps.length > 0 && (
                <ToolExecutionTrace steps={m.toolSteps} />
              )}

              <div
                className={cn(
                  "rounded-2xl px-4 py-3 text-[13.5px] leading-relaxed shadow-sm",
                  m.role === "user"
                    ? "bg-gradient-to-br from-accent to-accent/90 text-ink font-medium rounded-tr-md whitespace-pre-wrap"
                    : "bg-surface border border-line/80 text-text rounded-tl-md"
                )}
              >
                {m.role === "assistant" ? (
                  <div
                    className="space-y-1 break-words"
                    dangerouslySetInnerHTML={{ __html: formatChatMarkdown(m.content) }}
                  />
                ) : (
                  m.content
                )}
              </div>

              <div
                className={cn(
                  "flex items-center gap-2 px-1 text-[10px] font-mono text-muted/80",
                  m.role === "user" ? "justify-end" : "justify-start"
                )}
              >
                <span>{m.timestamp}</span>
                {m.role === "assistant" && m.content && (
                  <button
                    type="button"
                    onClick={() => handleCopy(m)}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 opacity-0 group-hover:opacity-100 hover:bg-surface-hover hover:text-text transition-all"
                    title="Copy response"
                  >
                    {copiedId === m.id ? (
                      <>
                        <Check size={10} className="text-emerald-400" />
                        <span className="text-emerald-400">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy size={10} />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}

        {/* Live Claude-style thinking + active tool execution pills */}
        {loading && (
          <div className="flex items-start gap-3 max-w-[85%] mr-auto">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-surface-hover border border-line text-accent">
              <Zap size={14} />
            </div>
            <ThinkingStatus
              verbs={TOOL_AGENT_THINKING_VERBS}
              activeToolLabel={activeToolLabel}
              toolSteps={liveToolSteps}
            />
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* ── Elevated Composer ─────────────────────────────── */}
      <form
        onSubmit={handleSubmit}
        className="border-t border-line/70 bg-surface px-4 pb-3 pt-3"
      >
        <div className="flex items-end gap-2 rounded-2xl border border-line bg-ink/60 px-3.5 py-2.5 focus-within:border-accent/60 focus-within:ring-2 focus-within:ring-accent/15 transition-all">
          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              autoResize();
            }}
            onKeyDown={handleKeyDown}
            placeholder={`Ask ${agentName} to look something up or run a tool…`}
            disabled={loading}
            className="flex-1 resize-none bg-transparent text-sm text-text placeholder:text-muted/70 outline-none leading-relaxed max-h-32"
          />
          <button
            type="submit"
            disabled={!input.trim() || loading}
            aria-label="Send message"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-ink shadow-sm transition-all hover:scale-105 active:scale-95 disabled:opacity-35 disabled:hover:scale-100"
          >
            <Send size={14} />
          </button>
        </div>
        <p className="mt-1.5 text-center text-[10.5px] text-muted/60">
          Press <kbd className="rounded border border-line bg-surface-hover px-1 font-mono text-[9.5px]">Enter</kbd> to send &middot; <kbd className="rounded border border-line bg-surface-hover px-1 font-mono text-[9.5px]">Shift+Enter</kbd> for new line
        </p>
      </form>
    </div>
  );
}
