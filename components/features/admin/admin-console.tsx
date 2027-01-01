"use client";

import { useEffect, useRef, useState } from "react";
import {
  Activity,
  Bot,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RefreshCw,
  Upload,
  Trash2,
  Play,
  Globe,
  Database,
  Layers,
  Search,
  Shield,
  Zap,
  Sparkles,
  Wrench,
  Target,
  Clock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/lib/hooks/use-toast";

type AdminStatus = {
  checkedAt: string;
  pipelines: {
    database: { status: string; latencyMs: number | null; pgvectorEnabled: boolean; error: string | null };
    embeddings: { status: string; provider: string; model: string; dimensions: number };
    chunking: { status: string; engine: string; strategies: string[] };
    retrieval: { status: string; mode: string; rrfK: number; candidateK: number; topK: number };
    llmFallback: {
      status: string;
      tier1: { name: string; model: string; ready: boolean };
      tier2: { name: string; model: string; ready: boolean };
      tier3: { name: string; model: string; ready: boolean };
    };
    ingestion: { status: string; inngestConfigured: boolean; mode: string };
    rateLimiter: { status: string; provider: string; configured: boolean };
    billing: { status: string; provider: string; configured: boolean };
  };
  counts: {
    totalDocs: number;
    totalChunks: number;
    totalChatbots: number;
    totalToolAgents: number;
  };
  siteBot: {
    exists: boolean;
    id?: string;
    name?: string;
    status?: string;
    documentsCount: number;
    readyDocumentsCount: number;
    chunksCount: number;
    restrictToContext?: boolean;
    leadCaptureEnabled?: boolean;
  };
};

type SiteBotDoc = {
  id: string;
  filename: string;
  fileType: string;
  charCount: number;
  status: string;
  enabled: boolean;
  errorMessage?: string | null;
  createdAt: string;
  _count?: { chunks: number };
};

type SiteBotData = {
  id: string;
  name: string;
  systemPrompt: string;
  welcomeMessage: string;
  restrictToContext: boolean;
  leadCaptureEnabled: boolean;
  status: "READY" | "DRAFT" | string;
  documents: SiteBotDoc[];
};

type EvalSummary = {
  config: {
    chunking: string;
    provider: string;
    mode: string;
    abstainThreshold: number;
    topK: number;
    totalChunks: number;
    strategyCounts: Record<string, number>;
    totalQuestions: number;
    answerableCount: number;
    unanswerableCount: number;
  };
  metrics: {
    recallAt1: number;
    recallAt3: number;
    recallAt5: number;
    docRecallAt1: number;
    docRecallAt3: number;
    docRecallAt5: number;
    mrr: number;
    contextGroundedness: number;
    abstentionAccuracy: number;
    falseAbstentionRate: number;
    lexicalFallbackRate: number;
    liveLlmFaithfulness?: number;
  };
  categories: Record<
    string,
    {
      questions: number;
      recallAt1?: number;
      recallAt3?: number;
      recallAt5?: number;
      mrr?: number;
      contextGroundedness?: number;
      abstentionAccuracy?: number;
    }
  >;
  misses: Array<{
    id: string;
    category: string;
    question: string;
    topSimilarity: number;
    topDocs: Array<{ filename: string; similarity: number }>;
  }>;
};

type EvalReport = {
  timestamp: string;
  baseline?: EvalSummary;
  current?: EvalSummary;
  summary?: EvalSummary;
};

const PLANNED_EVAL_SUITES = [
  {
    name: "Tool-Calling Eval",
    icon: Wrench,
    status: "Planned",
    description:
      "Measure tool selection accuracy, JSON argument validity, and multi-round task completion (MAX_TOOL_ROUNDS = 3).",
  },
  {
    name: "MCP Integration Eval",
    icon: Globe,
    status: "Planned",
    description:
      "Verify remote Streamable HTTP discovery, JSON-RPC 2.0 handshake, schema translation, and timeout recovery.",
  },
  {
    name: "Live LLM Faithfulness Eval",
    icon: Sparkles,
    status: "Planned",
    description:
      "Claim-by-claim hallucination judge against real visitor conversations and wasAnswered fallback flags.",
  },
  {
    name: "Lead Qualification Eval",
    icon: Target,
    status: "Planned",
    description:
      "Benchmark Automation Agent qualification precision, recall, and score calibration on labeled inbound leads.",
  },
  {
    name: "Fallback & Latency Resilience Eval",
    icon: Clock,
    status: "Planned",
    description:
      "Simulate 429/TPM rate limits to validate Groq 120B → 20B → Gemini mid-stream continuation and p50/p95 latency.",
  },
  {
    name: "Prompt-Injection & SSRF Security Eval",
    icon: Shield,
    status: "Planned",
    description:
      "Adversarial tests covering DNS rebinding, private IP blocking (assertUrlIsSafe), and context-boundary jailbreaks.",
  },
];

function StatusPill({ status }: { status: string }) {
  const normalized = status.toLowerCase();
  if (normalized === "healthy") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-400 ring-1 ring-emerald-500/20">
        <CheckCircle2 size={11} /> Healthy
      </span>
    );
  }
  if (
    normalized === "degraded" ||
    normalized === "unconfigured" ||
    normalized === "offline_fallback" ||
    normalized === "fail_open" ||
    normalized === "sync_mode" ||
    normalized === "lexical_or_offline"
  ) {
    const label =
      normalized === "offline_fallback"
        ? "Offline Mode"
        : normalized === "fail_open"
        ? "Fail-Open"
        : normalized === "sync_mode"
        ? "Sync Mode"
        : normalized === "lexical_or_offline"
        ? "Lexical / Offline"
        : normalized === "unconfigured"
        ? "Not Configured"
        : "Degraded";
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-400 ring-1 ring-amber-500/20">
        <AlertTriangle size={11} /> {label}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2 py-0.5 text-[11px] font-medium text-rose-400 ring-1 ring-rose-500/20">
      <XCircle size={11} /> {status}
    </span>
  );
}

export function AdminConsole({
  adminEmail,
  authorizedBy,
  initialEvalReport,
}: {
  adminEmail: string;
  authorizedBy: string;
  initialEvalReport: EvalReport | null;
}) {
  const [status, setStatus] = useState<AdminStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);

  const [siteBot, setSiteBot] = useState<SiteBotData | null>(null);
  const [siteBotError, setSiteBotError] = useState<string | null>(null);
  const [savingBot, setSavingBot] = useState(false);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [draftName, setDraftName] = useState("");
  const [draftPrompt, setDraftPrompt] = useState("");
  const [draftWelcome, setDraftWelcome] = useState("");
  const [draftRestrict, setDraftRestrict] = useState(true);
  const [draftLeadCapture, setDraftLeadCapture] = useState(false);
  const [draftStatus, setDraftStatus] = useState<"READY" | "DRAFT">("READY");

  const [evalReport, setEvalReport] = useState<EvalReport | null>(initialEvalReport);
  const [runningEvalMode, setRunningEvalMode] = useState<"offline" | "online" | null>(null);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [evalDurationMs, setEvalDurationMs] = useState<number | null>(null);

  async function refreshStatus() {
    setLoadingStatus(true);
    try {
      const res = await fetch("/api/admin/status", { cache: "no-store" });
      if (res.ok) {
        setStatus(await res.json());
      }
    } finally {
      setLoadingStatus(false);
    }
  }

  async function loadSiteBot() {
    setSiteBotError(null);
    try {
      const res = await fetch("/api/admin/site-bot", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSiteBotError(data.error ?? "Database unavailable — cannot load website chatbot right now.");
        return;
      }
      const bot: SiteBotData = data.chatbot;
      setSiteBot(bot);
      setDraftName(bot.name);
      setDraftPrompt(bot.systemPrompt);
      setDraftWelcome(bot.welcomeMessage);
      setDraftRestrict(bot.restrictToContext);
      setDraftLeadCapture(bot.leadCaptureEnabled);
      setDraftStatus(bot.status === "DRAFT" ? "DRAFT" : "READY");
    } catch {
      setSiteBotError("Network error loading website chatbot.");
    }
  }

  useEffect(() => {
    refreshStatus();
    loadSiteBot();
  }, []);

  async function handleSaveSiteBot() {
    setSavingBot(true);
    try {
      const res = await fetch("/api/admin/site-bot", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: draftName,
          systemPrompt: draftPrompt,
          welcomeMessage: draftWelcome,
          restrictToContext: draftRestrict,
          leadCaptureEnabled: draftLeadCapture,
          status: draftStatus,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Failed to save website chatbot settings");
        return;
      }
      setSiteBot(data.chatbot);
      toast.success("Website chatbot settings saved");
      refreshStatus();
    } catch {
      toast.error("Network error saving settings");
    } finally {
      setSavingBot(false);
    }
  }

  async function handleUploadFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    setUploadingDoc(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/admin/site-bot/documents", {
        method: "POST",
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Failed to ingest document");
        return;
      }
      toast.success(
        `Ingested "${file.name}"${
          data.ingest?.strategy ? ` (${data.ingest.strategy}, ${data.ingest.chunkCount ?? 0} chunks)` : ""
        }`
      );
      await loadSiteBot();
      await refreshStatus();
    } catch {
      toast.error("Network error uploading document");
    } finally {
      setUploadingDoc(false);
    }
  }

  async function handleToggleDoc(doc: SiteBotDoc) {
    try {
      const res = await fetch(`/api/admin/site-bot/documents/${doc.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !doc.enabled }),
      });
      if (!res.ok) {
        toast.error("Failed to toggle document");
        return;
      }
      await loadSiteBot();
      await refreshStatus();
    } catch {
      toast.error("Network error updating document");
    }
  }

  async function handleDeleteDoc(doc: SiteBotDoc) {
    if (!confirm(`Delete "${doc.filename}" from the Uveriq website chatbot?`)) return;
    try {
      const res = await fetch(`/api/admin/site-bot/documents/${doc.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        toast.error("Failed to delete document");
        return;
      }
      toast.success("Document deleted");
      await loadSiteBot();
      await refreshStatus();
    } catch {
      toast.error("Network error deleting document");
    }
  }

  async function handleRunEval(mode: "offline" | "online") {
    setRunningEvalMode(mode);
    setEvalError(null);
    try {
      const res = await fetch("/api/admin/evals/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setEvalError(data.error ?? "Eval failed");
        toast.error(data.error ?? "Eval failed");
        return;
      }
      setEvalReport(data.report);
      setEvalDurationMs(data.durationMs ?? null);
      toast.success(
        `${mode === "online" ? "Online" : "Offline"} Retrieval Eval completed in ${Math.round(
          (data.durationMs ?? 0) / 100
        ) / 10}s`
      );
    } catch {
      setEvalError("Network error running eval");
    } finally {
      setRunningEvalMode(null);
    }
  }

  const activeSummary: EvalSummary | null =
    evalReport?.current ?? evalReport?.summary ?? null;
  const baselineSummary: EvalSummary | null = evalReport?.baseline ?? null;

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-line pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/15 text-accent ring-1 ring-accent/25">
              <Shield size={18} />
            </div>
            <h1 className="font-display text-2xl font-semibold text-text">Platform Admin Console</h1>
          </div>
          <p className="mt-1 text-xs text-muted">
            Signed in as <span className="font-mono text-text">{adminEmail}</span> · Authorized via{" "}
            <span className="font-mono text-text">{authorizedBy}</span>
          </p>
        </div>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => {
            refreshStatus();
            loadSiteBot();
          }}
          loading={loadingStatus}
        >
          <RefreshCw size={14} className="mr-1.5" />
          Refresh Status
        </Button>
      </div>

      {/* SECTION 1: Pipeline & Retrieval Engine Indicators */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Activity size={16} className="text-accent" />
          <h2 className="font-display text-lg font-medium text-text">
            Website Pipelines &amp; Retrieval Engine Status
          </h2>
        </div>

        {status ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-lg border border-line bg-surface p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
                  <Database size={13} /> Database &amp; pgvector
                </span>
                <StatusPill status={status.pipelines.database.status} />
              </div>
              <p className="text-sm font-semibold text-text">
                {status.pipelines.database.pgvectorEnabled ? "pgvector Ready" : "No Vector Ext"}
                {status.pipelines.database.latencyMs !== null && (
                  <span className="ml-2 text-xs font-mono text-muted">
                    {status.pipelines.database.latencyMs}ms
                  </span>
                )}
              </p>
              <p className="text-[11px] text-muted truncate">
                {status.pipelines.database.error
                  ? status.pipelines.database.error
                  : `${status.counts.totalDocs} docs · ${status.counts.totalChunks} chunks · ${status.counts.totalChatbots} bots`}
              </p>
            </div>

            <div className="rounded-lg border border-line bg-surface p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
                  <Sparkles size={13} /> Embeddings Engine
                </span>
                <StatusPill status={status.pipelines.embeddings.status} />
              </div>
              <p className="text-sm font-semibold text-text capitalize">
                {status.pipelines.embeddings.provider} ({status.pipelines.embeddings.dimensions}d)
              </p>
              <p className="text-[11px] text-muted truncate">{status.pipelines.embeddings.model}</p>
            </div>

            <div className="rounded-lg border border-line bg-surface p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
                  <Layers size={13} /> Chunking Pipeline
                </span>
                <StatusPill status={status.pipelines.chunking.status} />
              </div>
              <p className="text-sm font-semibold text-text font-mono">
                {status.pipelines.chunking.engine}
              </p>
              <p className="text-[11px] text-muted">
                {status.pipelines.chunking.strategies.length} format strategies (PDF, CSV, TSV, MD, JSON, TXT)
              </p>
            </div>

            <div className="rounded-lg border border-line bg-surface p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
                  <Search size={13} /> Hybrid Retrieval
                </span>
                <StatusPill status={status.pipelines.retrieval.status} />
              </div>
              <p className="text-sm font-semibold text-text">Vector + Lexical RRF</p>
              <p className="text-[11px] text-muted font-mono">
                k={status.pipelines.retrieval.rrfK} · cand={status.pipelines.retrieval.candidateK} · top={status.pipelines.retrieval.topK}
              </p>
            </div>

            <div className="rounded-lg border border-line bg-surface p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
                  <Zap size={13} /> LLM Fallback Chain
                </span>
                <StatusPill status={status.pipelines.llmFallback.status} />
              </div>
              <p className="text-xs text-text font-mono truncate">
                {status.pipelines.llmFallback.tier1.ready ? "✓" : "×"} {status.pipelines.llmFallback.tier1.model}
              </p>
              <p className="text-[11px] text-muted font-mono truncate">
                → {status.pipelines.llmFallback.tier2.model} → {status.pipelines.llmFallback.tier3.model} ({status.pipelines.llmFallback.tier3.ready ? "ready" : "no key"})
              </p>
            </div>

            <div className="rounded-lg border border-line bg-surface p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
                  <RefreshCw size={13} /> Ingestion Pipeline
                </span>
                <StatusPill status={status.pipelines.ingestion.status} />
              </div>
              <p className="text-sm font-semibold text-text">{status.pipelines.ingestion.mode}</p>
              <p className="text-[11px] text-muted">Idempotent chunk delete + upsert</p>
            </div>

            <div className="rounded-lg border border-line bg-surface p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
                  <Shield size={13} /> Rate Limiter
                </span>
                <StatusPill status={status.pipelines.rateLimiter.status} />
              </div>
              <p className="text-sm font-semibold text-text">{status.pipelines.rateLimiter.provider}</p>
              <p className="text-[11px] text-muted">
                {status.pipelines.rateLimiter.configured ? "Sliding window active" : "Fails open (no Redis keys)"}
              </p>
            </div>

            <div className="rounded-lg border border-line bg-surface p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
                  <Bot size={13} /> Website Chatbot
                </span>
                <StatusPill
                  status={
                    status.siteBot.exists && status.siteBot.status === "READY"
                      ? "healthy"
                      : "unconfigured"
                  }
                />
              </div>
              <p className="text-sm font-semibold text-text">
                {status.siteBot.exists
                  ? `${status.siteBot.readyDocumentsCount}/${status.siteBot.documentsCount} docs active`
                  : "Using Built-in FAQ"}
              </p>
              <p className="text-[11px] text-muted">
                {status.siteBot.exists
                  ? `${status.siteBot.chunksCount} indexed chunks`
                  : "Upload a doc below to enable live RAG"}
              </p>
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-line bg-surface p-6 text-xs text-muted">
            Loading pipeline status indicators...
          </div>
        )}
      </section>

      {/* SECTION 2: Website Chatbot Controls & Document Ingestion */}
      <section className="rounded-xl border border-line bg-surface p-5 space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Bot size={17} className="text-accent" />
              <h2 className="font-display text-lg font-medium text-text">
                Uveriq Website Chatbot Controls &amp; Ingestion
              </h2>
              {siteBot && <Badge status={siteBot.status} />}
            </div>
            <p className="mt-0.5 text-xs text-muted">
              Controls the live assistant widget shown on your website via{" "}
              <code className="font-mono text-text">/api/site-chat</code>. Falls back to built-in FAQs if paused or offline.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.txt,.csv,.tsv,.md,.markdown,.json,application/pdf,text/plain,text/csv,text/tab-separated-values,text/markdown,application/json"
              onChange={handleUploadFile}
              className="hidden"
            />
            <Button
              type="button"
              loading={uploadingDoc}
              disabled={!siteBot}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={14} className="mr-1.5" />
              {uploadingDoc ? "Ingesting..." : "Ingest Document"}
            </Button>
          </div>
        </div>

        {siteBotError ? (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-300">
            {siteBotError} — The offline Retrieval Eval runner below still works without database connectivity.
          </div>
        ) : siteBot ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Settings form */}
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-muted mb-1">Display Name</label>
                <input
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  className="w-full rounded-md border border-line bg-ink px-3 py-2 text-sm text-text focus:border-accent focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-muted mb-1">
                  System Prompt (Guardrails &amp; Persona)
                </label>
                <textarea
                  rows={4}
                  value={draftPrompt}
                  onChange={(e) => setDraftPrompt(e.target.value)}
                  className="w-full rounded-md border border-line bg-ink px-3 py-2 text-xs font-mono text-text focus:border-accent focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-muted mb-1">Welcome Message</label>
                <input
                  value={draftWelcome}
                  onChange={(e) => setDraftWelcome(e.target.value)}
                  className="w-full rounded-md border border-line bg-ink px-3 py-2 text-sm text-text focus:border-accent focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-5 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-text cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftStatus === "READY"}
                    onChange={(e) => setDraftStatus(e.target.checked ? "READY" : "DRAFT")}
                    className="accent-accent"
                  />
                  Live RAG Enabled
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-text cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftRestrict}
                    onChange={(e) => setDraftRestrict(e.target.checked)}
                    className="accent-accent"
                  />
                  Restrict to Context Guardrail
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-text cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftLeadCapture}
                    onChange={(e) => setDraftLeadCapture(e.target.checked)}
                    className="accent-accent"
                  />
                  Capture Email on Fallback
                </label>
              </div>

              <Button type="button" onClick={handleSaveSiteBot} loading={savingBot} size="sm">
                Save Website Bot Settings
              </Button>
            </div>

            {/* Documents list */}
            <div className="space-y-2.5">
              <p className="text-xs font-medium text-muted">
                Ingested Documents ({siteBot.documents.length}) · PDF, TXT, CSV, TSV, MD, JSON
              </p>
              {siteBot.documents.length === 0 ? (
                <div className="rounded-lg border border-dashed border-line bg-ink/50 p-6 text-center text-xs text-muted">
                  No documents ingested yet. Upload files to power Uveriq&apos;s live website assistant.
                </div>
              ) : (
                <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                  {siteBot.documents.map((doc) => (
                    <div
                      key={doc.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-line bg-ink px-3 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-xs font-medium text-text">{doc.filename}</span>
                          <Badge status={doc.status} />
                        </div>
                        <p className="mt-0.5 text-[11px] font-mono text-muted">
                          {doc.fileType.toUpperCase()} · {doc._count?.chunks ?? 0} chunks ·{" "}
                          {doc.charCount.toLocaleString()} chars
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <input
                          type="checkbox"
                          checked={doc.enabled}
                          onChange={() => handleToggleDoc(doc)}
                          title="Enable/disable document in retrieval"
                          className="accent-accent cursor-pointer"
                        />
                        <button
                          type="button"
                          onClick={() => handleDeleteDoc(doc)}
                          className="rounded p-1 text-muted hover:bg-danger/10 hover:text-danger"
                          title="Delete document"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="text-xs text-muted">Loading website chatbot configuration...</div>
        )}
      </section>

      {/* SECTION 3: Retrieval Eval Runner (Offline & Online) */}
      <section className="rounded-xl border border-line bg-surface p-5 space-y-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Search size={17} className="text-accent" />
              <h2 className="font-display text-lg font-medium text-text">
                Retrieval Eval Suite (Offline &amp; Online)
              </h2>
              <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-medium text-accent">
                Retrieval Only
              </span>
            </div>
            <p className="mt-0.5 text-xs text-muted">
              Benchmarks Uveriq&apos;s shared retrieval engine (chunking + embeddings + hybrid RRF) on 60 labeled questions (50 answerable, 10 unanswerable). Tool-calling and other eval suites are tracked in the roadmap below.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              onClick={() => handleRunEval("offline")}
              loading={runningEvalMode === "offline"}
              disabled={runningEvalMode !== null}
            >
              <Play size={14} className="mr-1.5" />
              Run Offline Retrieval Eval
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => handleRunEval("online")}
              loading={runningEvalMode === "online"}
              disabled={runningEvalMode !== null}
            >
              <Globe size={14} className="mr-1.5" />
              Run Online Retrieval Eval
            </Button>
          </div>
        </div>

        {evalError && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
            {evalError}
          </div>
        )}

        {activeSummary ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-muted">
              <span>
                Last run: {evalReport?.timestamp ? new Date(evalReport.timestamp).toLocaleString() : "—"}
              </span>
              {evalDurationMs !== null && <span>· Duration: {(evalDurationMs / 1000).toFixed(1)}s</span>}
              <span>· Embeddings: {activeSummary.config.provider}</span>
              <span>· Mode: {activeSummary.config.mode}</span>
              <span>· Chunks: {activeSummary.config.totalChunks}</span>
            </div>

            {/* KPI Cards */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {[
                {
                  label: "Evidence R@1",
                  val: `${activeSummary.metrics.recallAt1}%`,
                  delta: baselineSummary
                    ? activeSummary.metrics.recallAt1 - baselineSummary.metrics.recallAt1
                    : null,
                },
                {
                  label: "Evidence R@3",
                  val: `${activeSummary.metrics.recallAt3}%`,
                  delta: baselineSummary
                    ? activeSummary.metrics.recallAt3 - baselineSummary.metrics.recallAt3
                    : null,
                },
                {
                  label: "Evidence R@5",
                  val: `${activeSummary.metrics.recallAt5}%`,
                  delta: baselineSummary
                    ? activeSummary.metrics.recallAt5 - baselineSummary.metrics.recallAt5
                    : null,
                },
                {
                  label: "Doc R@5",
                  val: `${activeSummary.metrics.docRecallAt5}%`,
                  delta: baselineSummary
                    ? activeSummary.metrics.docRecallAt5 - baselineSummary.metrics.docRecallAt5
                    : null,
                },
                {
                  label: "MRR",
                  val: activeSummary.metrics.mrr.toFixed(3),
                  delta: baselineSummary
                    ? Number((activeSummary.metrics.mrr - baselineSummary.metrics.mrr).toFixed(3))
                    : null,
                  raw: true,
                },
                {
                  label: "Groundedness",
                  val: `${activeSummary.metrics.contextGroundedness}%`,
                  delta: baselineSummary
                    ? activeSummary.metrics.contextGroundedness -
                      baselineSummary.metrics.contextGroundedness
                    : null,
                },
              ].map((kpi) => (
                <div key={kpi.label} className="rounded-lg border border-line bg-ink p-3">
                  <p className="text-[11px] text-muted">{kpi.label}</p>
                  <p className="mt-1 font-display text-xl font-semibold text-text">{kpi.val}</p>
                  {kpi.delta !== null && (
                    <p
                      className={`mt-0.5 text-[11px] font-mono ${
                        kpi.delta >= 0 ? "text-emerald-400" : "text-amber-400"
                      }`}
                    >
                      {kpi.delta >= 0 ? "+" : ""}
                      {kpi.raw ? kpi.delta.toFixed(3) : `${kpi.delta.toFixed(1)} pp`} vs naive
                    </p>
                  )}
                </div>
              ))}
            </div>

            {activeSummary.metrics.liveLlmFaithfulness !== undefined && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
                Live LLM-as-a-Judge Faithfulness:{" "}
                <span className="font-semibold">{activeSummary.metrics.liveLlmFaithfulness}%</span>
              </div>
            )}

            {/* Category breakdown */}
            <div className="overflow-x-auto rounded-lg border border-line">
              <table className="w-full text-left text-xs">
                <thead className="bg-ink text-muted">
                  <tr>
                    <th className="px-3 py-2 font-medium">Category</th>
                    <th className="px-3 py-2 font-medium">Questions</th>
                    <th className="px-3 py-2 font-medium">R@1</th>
                    <th className="px-3 py-2 font-medium">R@3</th>
                    <th className="px-3 py-2 font-medium">R@5</th>
                    <th className="px-3 py-2 font-medium">MRR</th>
                    <th className="px-3 py-2 font-medium">Grounded / Abstain</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {Object.entries(activeSummary.categories).map(([cat, stats]) => (
                    <tr key={cat} className="hover:bg-surface-hover/50">
                      <td className="px-3 py-2 font-mono text-text">{cat}</td>
                      <td className="px-3 py-2 text-muted">{stats.questions}</td>
                      <td className="px-3 py-2 text-text">
                        {stats.recallAt1 !== undefined ? `${stats.recallAt1}%` : "—"}
                      </td>
                      <td className="px-3 py-2 text-text">
                        {stats.recallAt3 !== undefined ? `${stats.recallAt3}%` : "—"}
                      </td>
                      <td className="px-3 py-2 text-text">
                        {stats.recallAt5 !== undefined ? `${stats.recallAt5}%` : "—"}
                      </td>
                      <td className="px-3 py-2 font-mono text-text">
                        {stats.mrr !== undefined ? stats.mrr.toFixed(3) : "—"}
                      </td>
                      <td className="px-3 py-2 text-text">
                        {cat === "unanswerable"
                          ? `${stats.abstentionAccuracy}% abstained`
                          : `${stats.contextGroundedness}%`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Missed questions */}
            {activeSummary.misses.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-muted">
                  Missed Evidence in Top-{activeSummary.config.topK} ({activeSummary.misses.length})
                </p>
                <div className="space-y-1.5">
                  {activeSummary.misses.map((m) => (
                    <div
                      key={m.id}
                      className="rounded-md border border-line bg-ink px-3 py-2 text-xs text-muted"
                    >
                      <span className="font-mono text-amber-400">[{m.id}]</span>{" "}
                      <span className="text-text">{m.question}</span>{" "}
                      <span className="font-mono text-[11px]">
                        (sim={m.topSimilarity}, top={m.topDocs[0]?.filename ?? "none"})
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-line bg-ink/50 p-6 text-center text-xs text-muted">
            No eval results yet. Click &ldquo;Run Offline Retrieval Eval&rdquo; to benchmark the retrieval engine live.
          </div>
        )}
      </section>

      {/* SECTION 4: Future Eval Suites Roadmap */}
      <section className="space-y-3">
        <div>
          <h2 className="font-display text-lg font-medium text-text">
            Planned Eval Suites (Roadmap)
          </h2>
          <p className="text-xs text-muted">
            Currently only <strong className="text-text">Retrieval Eval</strong> is implemented. These future suites are tracked here so you can build them next.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {PLANNED_EVAL_SUITES.map((suite) => {
            const Icon = suite.icon;
            return (
              <div
                key={suite.name}
                className="rounded-lg border border-dashed border-line bg-surface/60 p-4 space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-sm font-medium text-text">
                    <Icon size={14} className="text-muted" />
                    {suite.name}
                  </span>
                  <span className="rounded-full bg-surface-hover px-2 py-0.5 text-[10px] font-medium text-muted ring-1 ring-line">
                    {suite.status}
                  </span>
                </div>
                <p className="text-xs text-muted leading-relaxed">{suite.description}</p>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
