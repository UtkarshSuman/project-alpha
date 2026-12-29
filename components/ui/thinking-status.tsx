// ============================================================================
// FEATURE: Claude-style animated thinking / tool-execution status indicator.
// Cycles through evocative verbs with a smooth shimmer sweep, pulsing sparkle,
// and live elapsed timer while waiting for the model — or shows the active
// tool execution label when a Tool Agent invokes a REST/RAG/MCP tool.
// ============================================================================

"use client";

import { useEffect, useState } from "react";
import { Sparkles, Loader2, CheckCircle2, AlertCircle, Database, Server, Globe } from "lucide-react";
import { cn } from "@/lib/utils";

export const CHATBOT_THINKING_VERBS = [
  "Thinking…",
  "Cogitating…",
  "Searching docs…",
  "Analyzing context…",
  "Reasoning…",
  "Synthesizing…",
  "Composing answer…",
];

export const TOOL_AGENT_THINKING_VERBS = [
  "Thinking…",
  "Cogitating…",
  "Reasoning…",
  "Planning steps…",
  "Evaluating tools…",
  "Synthesizing…",
  "Drafting response…",
];

export type ToolStepItem = {
  tool: string;
  kind: "rag" | "mcp" | "api";
  label: string;
  status: "running" | "done" | "error";
};

function ToolKindIcon({ kind }: { kind: "rag" | "mcp" | "api" }) {
  if (kind === "rag") return <Database size={11} className="shrink-0" />;
  if (kind === "mcp") return <Server size={11} className="shrink-0" />;
  return <Globe size={11} className="shrink-0" />;
}

export function ThinkingStatus({
  verbs = CHATBOT_THINKING_VERBS,
  activeToolLabel,
  toolSteps = [],
  className,
}: {
  verbs?: string[];
  activeToolLabel?: string | null;
  toolSteps?: ToolStepItem[];
  className?: string;
}) {
  const [idx, setIdx] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    const verbTimer = setInterval(() => {
      setIdx((prev) => (prev + 1) % verbs.length);
    }, 2200);
    const secTimer = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => {
      clearInterval(verbTimer);
      clearInterval(secTimer);
    };
  }, [verbs.length]);

  const currentLabel = activeToolLabel || verbs[idx % verbs.length];

  return (
    <div className={cn("space-y-2", className)}>
      {/* Animated shimmer pill */}
      <div className="inline-flex items-center gap-2 rounded-full border border-line/80 bg-surface-hover/70 px-3.5 py-2 backdrop-blur-sm">
        <style>{`
          @keyframes uveriq-shimmer {
            0% { background-position: -200% 0; }
            100% { background-position: 200% 0; }
          }
          @keyframes uveriq-sparkle-pulse {
            0%, 100% { transform: scale(1) rotate(0deg); opacity: 0.85; }
            50% { transform: scale(1.18) rotate(12deg); opacity: 1; }
          }
          .uveriq-shimmer-text {
            background: linear-gradient(
              90deg,
              var(--muted) 0%,
              var(--text) 45%,
              var(--accent) 55%,
              var(--muted) 100%
            );
            background-size: 200% 100%;
            -webkit-background-clip: text;
            background-clip: text;
            color: transparent;
            animation: uveriq-shimmer 2.1s linear infinite;
          }
          .uveriq-sparkle {
            animation: uveriq-sparkle-pulse 1.8s ease-in-out infinite;
          }
        `}</style>

        {activeToolLabel ? (
          <Loader2 size={13} className="animate-spin text-accent shrink-0" />
        ) : (
          <Sparkles size={13} className="uveriq-sparkle text-accent shrink-0" />
        )}

        <span
          key={currentLabel}
          className="uveriq-shimmer-text text-xs font-medium tracking-tight transition-opacity duration-300"
        >
          {currentLabel}
        </span>

        {elapsedSec >= 2 && (
          <span className="font-mono text-[10px] text-muted/70 tabular-nums">
            {elapsedSec}s
          </span>
        )}
      </div>

      {/* Live tool execution trace */}
      {toolSteps.length > 0 && (
        <ToolExecutionTrace steps={toolSteps} />
      )}
    </div>
  );
}

export function ToolExecutionTrace({
  steps,
  className,
}: {
  steps: ToolStepItem[];
  className?: string;
}) {
  if (steps.length === 0) return null;

  return (
    <div className={cn("flex flex-wrap gap-1.5", className)}>
      {steps.map((step, i) => (
        <span
          key={`${step.tool}-${i}`}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10.5px] transition-colors",
            step.status === "running"
              ? "border-accent/40 bg-accent/10 text-accent"
              : step.status === "error"
              ? "border-danger/30 bg-danger/10 text-danger"
              : "border-emerald-500/25 bg-emerald-500/10 text-emerald-400"
          )}
        >
          {step.status === "running" ? (
            <Loader2 size={10} className="animate-spin shrink-0" />
          ) : step.status === "error" ? (
            <AlertCircle size={10} className="shrink-0" />
          ) : (
            <CheckCircle2 size={10} className="shrink-0" />
          )}
          <ToolKindIcon kind={step.kind} />
          <span className="truncate max-w-[180px]">{step.tool}</span>
        </span>
      ))}
    </div>
  );
}
