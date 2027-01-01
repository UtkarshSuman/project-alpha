// ============================================================================
// FEATURE: Admin Pipeline & Retrieval Engine Status API
// Returns real-time health indicators for DB/pgvector, embeddings, chunking,
// hybrid RRF retrieval, 3-tier LLM fallback chain, Inngest, Redis, and the
// Uveriq website chatbot.
// ============================================================================

import { NextResponse } from "next/server";
import { requirePlatformAdmin } from "@/lib/auth/platform-admin";
import { ForbiddenError, UnauthorizedError } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { findSiteChatbot } from "@/lib/ai/site-chatbot";

export const dynamic = "force-dynamic";

function detectEmbeddingProvider() {
  const explicit = process.env.EMBEDDINGS_PROVIDER?.toLowerCase();
  if (explicit === "gemini" || (!explicit && (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY))) {
    return { provider: "gemini", model: "gemini-embedding-001 (384d)", liveApi: true };
  }
  if (explicit === "openai" || (!explicit && process.env.OPENAI_API_KEY)) {
    return { provider: "openai", model: "text-embedding-3-small (384d)", liveApi: true };
  }
  if ((explicit === "huggingface" || explicit === "hf") && process.env.HF_TOKEN) {
    return { provider: "huggingface", model: "all-MiniLM-L6-v2 (384d)", liveApi: true };
  }
  return { provider: "fast", model: "Deterministic n-gram hashing (384d)", liveApi: false };
}

export async function GET() {
  try {
    await requirePlatformAdmin();
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }
    if (err instanceof ForbiddenError) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json({ error: "Auth error" }, { status: 500 });
  }

  let dbOk = false;
  let dbLatencyMs: number | null = null;
  let dbError: string | null = null;
  let pgvectorEnabled = false;
  let totalDocs = 0;
  let totalChunks = 0;
  let totalChatbots = 0;
  let totalToolAgents = 0;
  let siteBotSummary: {
    exists: boolean;
    id?: string;
    name?: string;
    status?: string;
    documentsCount: number;
    readyDocumentsCount: number;
    chunksCount: number;
    restrictToContext?: boolean;
    leadCaptureEnabled?: boolean;
  } = { exists: false, documentsCount: 0, readyDocumentsCount: 0, chunksCount: 0 };

  const start = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbOk = true;
    dbLatencyMs = Date.now() - start;

    try {
      const extRows = await prisma.$queryRaw<Array<{ extname: string }>>`
        SELECT extname FROM pg_extension WHERE extname = 'vector'
      `;
      pgvectorEnabled = extRows.length > 0;
    } catch {
      pgvectorEnabled = false;
    }

    const [docs, chunks, bots, agents, siteBot] = await Promise.all([
      prisma.document.count(),
      prisma.documentChunk.count(),
      prisma.chatbot.count(),
      prisma.toolAgent.count(),
      findSiteChatbot(),
    ]);

    totalDocs = docs;
    totalChunks = chunks;
    totalChatbots = bots;
    totalToolAgents = agents;

    if (siteBot) {
      const chunksCount = siteBot.documents.reduce((acc, d) => acc + (d._count?.chunks ?? 0), 0);
      siteBotSummary = {
        exists: true,
        id: siteBot.id,
        name: siteBot.name,
        status: siteBot.status,
        documentsCount: siteBot.documents.length,
        readyDocumentsCount: siteBot.documents.filter((d) => d.status === "READY" && d.enabled).length,
        chunksCount,
        restrictToContext: siteBot.restrictToContext,
        leadCaptureEnabled: siteBot.leadCaptureEnabled,
      };
    }
  } catch (err: any) {
    dbOk = false;
    dbLatencyMs = Date.now() - start;
    dbError = String(err?.message ?? "Database unreachable").slice(0, 220);
  }

  const embedding = detectEmbeddingProvider();
  const hasGroq = Boolean(process.env.GROQ_API_KEY);
  const hasGemini = Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
  const hasInngest = Boolean(process.env.INNGEST_EVENT_KEY || process.env.INNGEST_SIGNING_KEY);
  const hasRedis = Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
  const hasRazorpay = Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);

  return NextResponse.json({
    checkedAt: new Date().toISOString(),
    pipelines: {
      database: {
        status: dbOk ? "healthy" : "degraded",
        latencyMs: dbLatencyMs,
        pgvectorEnabled,
        error: dbError,
      },
      embeddings: {
        status: embedding.liveApi ? "healthy" : "offline_fallback",
        provider: embedding.provider,
        model: embedding.model,
        dimensions: 384,
      },
      chunking: {
        status: "healthy",
        engine: "chunkDocumentByType",
        strategies: ["table_rows", "markdown_sections", "json_records", "pdf_pages", "recursive_text"],
      },
      retrieval: {
        status: dbOk && pgvectorEnabled ? "healthy" : "lexical_or_offline",
        mode: "Hybrid Vector + Lexical RRF",
        rrfK: 60,
        candidateK: 15,
        topK: 5,
      },
      llmFallback: {
        status: hasGroq || hasGemini ? "healthy" : "unconfigured",
        tier1: { name: "Groq Primary", model: process.env.GROQ_MODEL || "openai/gpt-oss-120b", ready: hasGroq },
        tier2: { name: "Groq Fallback", model: process.env.GROQ_FALLBACK_MODEL || "openai/gpt-oss-20b", ready: hasGroq },
        tier3: { name: "Gemini Fallback", model: process.env.GEMINI_CHAT_MODEL || "gemini-2.5-flash", ready: hasGemini },
      },
      ingestion: {
        status: hasInngest ? "healthy" : "sync_mode",
        inngestConfigured: hasInngest,
        mode: hasInngest ? "Async (Inngest, retries: 2)" : "Direct Sync (processDocument)",
      },
      rateLimiter: {
        status: hasRedis ? "healthy" : "fail_open",
        provider: "Upstash Redis",
        configured: hasRedis,
      },
      billing: {
        status: hasRazorpay ? "healthy" : "unconfigured",
        provider: "Razorpay",
        configured: hasRazorpay,
      },
    },
    counts: {
      totalDocs,
      totalChunks,
      totalChatbots,
      totalToolAgents,
    },
    siteBot: siteBotSummary,
  });
}
