// ============================================================================
// FEATURE: RAG Chatbot Playground (Modern UI + Claude-style Thinking Status)
// Interactive test console with real-time token streaming, markdown rendering,
// hover copy button, citation badges, and animated thinking/cogitating states.
// ============================================================================

"use client";

import { useState, useRef, useEffect } from "react";
import {
  Send,
  RotateCcw,
  Bot,
  User,
  FileText,
  AlertCircle,
  ShieldCheck,
  CheckCircle2,
  Copy,
  Check,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ThinkingStatus, CHATBOT_THINKING_VERBS } from "@/components/ui/thinking-status";
import { formatChatMarkdown } from "@/components/ui/chat-markdown";
import { cn } from "@/lib/utils";

type SourceCitation = {
  filename: string;
  similarity: number;
};

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  sources?: SourceCitation[];
};

type Props = {
  chatbotId: string;
  chatbotName: string;
  status: "DRAFT" | "INGESTING" | "READY" | "ERROR";
  model: string;
  welcomeMessage: string;
  documentCount: number;
  restrictToContext: boolean;
};

const STARTER_PROMPTS = [
  "Summarize the main topics in your documents",
  "What key policies or rules should I know?",
  "Give me a quick overview with bullet points",
];

export function ChatbotPlayground({
  chatbotId,
  chatbotName,
  status: initialStatus,
  model,
  welcomeMessage,
  documentCount,
  restrictToContext,
}: Props) {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "initial",
      role: "assistant",
      content: welcomeMessage || "Hello! Ask me any question based on your uploaded documents.",
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [currentStatus, setCurrentStatus] = useState(initialStatus);
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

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

  async function sendText(userText: string) {
    if (!userText.trim() || loading) return;

    const cleanText = userText.trim();
    const userMsg: Message = {
      id: Math.random().toString(36).substring(7),
      role: "user",
      content: cleanText,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    setLoading(true);

    try {
      const res = await fetch(`/api/chat/${chatbotId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: cleanText, sessionId }),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        setMessages((prev) => [
          ...prev,
          {
            id: Math.random().toString(36).substring(7),
            role: "assistant",
            content: `Error: ${errorData.error ?? "Failed to get response"}`,
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          },
        ]);
        return;
      }

      const returnedSessionId = res.headers.get("X-Session-Id");
      if (returnedSessionId) setSessionId(returnedSessionId);

      let citations: SourceCitation[] = [];
      const sourcesRaw = res.headers.get("X-Sources");
      if (sourcesRaw) {
        try {
          citations = JSON.parse(decodeURIComponent(sourcesRaw));
        } catch {
          // ignore
        }
      }

      if (currentStatus !== "READY") setCurrentStatus("READY");

      const assistantId = Math.random().toString(36).substring(7);
      const timestamp = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

      if (res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let accumulated = "";
        let messageAdded = false;

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          const chunk = decoder.decode(value, { stream: true });
          if (!chunk) continue;
          accumulated += chunk;
          if (!messageAdded) {
            messageAdded = true;
            setLoading(false);
            setMessages((prev) => [
              ...prev,
              {
                id: assistantId,
                role: "assistant",
                content: accumulated,
                timestamp,
                sources: citations,
              },
            ]);
          } else {
            const snapshot = accumulated;
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content: snapshot } : m))
            );
          }
        }

        if (!messageAdded) {
          setMessages((prev) => [
            ...prev,
            {
              id: assistantId,
              role: "assistant",
              content: accumulated || "I'm not sure how to respond to that.",
              timestamp,
              sources: citations,
            },
          ]);
        }
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: Math.random().toString(36).substring(7),
          role: "assistant",
          content: "Network error occurred while communicating with the chatbot. Please try again.",
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
    } finally {
      setLoading(false);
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
    setMessages([
      {
        id: "initial",
        role: "assistant",
        content: welcomeMessage || "Hello! Ask me any question based on your uploaded documents.",
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      },
    ]);
    setSessionId(undefined);
  }

  const showStarters = messages.length <= 1 && !loading && documentCount > 0;

  return (
    <div className="flex h-[680px] flex-col rounded-2xl border border-line/80 bg-surface shadow-elevate-md overflow-hidden">
      {/* ── Sleek Header ──────────────────────────────────── */}
      <div className="flex items-center justify-between border-b border-line/70 px-5 py-3.5 bg-gradient-to-r from-surface via-surface to-surface-hover/40 backdrop-blur-sm">
        <div className="flex items-center gap-3 min-w-0">
          <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-accent/20 to-accent-2/10 ring-1 ring-accent/30">
            <Bot size={18} className="text-accent" />
            <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-surface" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-sm font-semibold text-text">{chatbotName}</span>
              <Badge status={currentStatus} />
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted font-mono">
              <span className="inline-flex items-center gap-1">
                <FileText size={11} className="text-accent-2" />
                {documentCount} doc{documentCount !== 1 ? "s" : ""}
              </span>
              <span className="opacity-40">&middot;</span>
              <span className="truncate max-w-[160px]">{model}</span>
              {restrictToContext && (
                <>
                  <span className="opacity-40">&middot;</span>
                  <span className="inline-flex items-center gap-1 text-accent">
                    <ShieldCheck size={11} /> Grounded
                  </span>
                </>
              )}
            </div>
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

      {documentCount === 0 && (
        <div className="flex items-center gap-2 border-b border-accent/20 bg-accent/10 px-5 py-2.5 text-xs text-accent">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>
            No documents uploaded yet. Go to the <strong>Overview</strong> tab to upload PDFs or TXT files so the chatbot can answer grounded questions.
          </span>
        </div>
      )}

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
              {m.role === "user" ? <User size={14} /> : <Sparkles size={14} />}
            </div>

            <div className="min-w-0 space-y-1.5">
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

                {/* Grounded Citations */}
                {m.sources && m.sources.length > 0 && (
                  <div className="mt-3 pt-2.5 border-t border-line/60">
                    <p className="mb-1.5 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-muted">
                      <FileText size={11} className="text-accent" />
                      Sources
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {m.sources.map((src, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1 rounded-full border border-line bg-ink/60 px-2.5 py-0.5 font-mono text-[10.5px] text-muted"
                        >
                          <CheckCircle2 size={10} className="text-emerald-400" />
                          <span className="truncate max-w-[180px]">{src.filename}</span>
                          <span className="text-accent-2">{src.similarity}%</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Timestamp + Copy button */}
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

        {/* Quick starter prompts */}
        {showStarters && (
          <div className="pl-11 pt-1 flex flex-wrap gap-2">
            {STARTER_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => sendText(prompt)}
                className="rounded-full border border-line bg-surface-hover/50 px-3.5 py-1.5 text-xs text-muted hover:border-accent/50 hover:bg-accent/5 hover:text-text transition-colors"
              >
                {prompt}
              </button>
            ))}
          </div>
        )}

        {/* Claude-style animated thinking / cogitating state */}
        {loading && (
          <div className="flex items-start gap-3 max-w-[85%] mr-auto">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-surface-hover border border-line text-accent">
              <Sparkles size={14} />
            </div>
            <ThinkingStatus verbs={CHATBOT_THINKING_VERBS} />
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
            placeholder={`Ask ${chatbotName} about your documents…`}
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
