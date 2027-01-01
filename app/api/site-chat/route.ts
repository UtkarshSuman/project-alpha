// ============================================================================
// FEATURE: Public Website Chatbot Endpoint (powers MascotChatPanel)
// Uses the admin-managed "site_guide" RAG Chatbot when enabled and grounded
// documents exist. Returns { fallback: true } gracefully when disabled or
// unavailable so the widget seamlessly falls back to local FAQs.
// ============================================================================

import { NextResponse } from "next/server";
import { findSiteChatbot } from "@/lib/ai/site-chatbot";
import { retrieveRelevantChunks } from "@/lib/ai/retrieve";
import { generateChatCompletion } from "@/lib/ai/chat";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    const history = Array.isArray(body?.history)
      ? body.history
          .filter(
            (m: any) =>
              (m?.role === "user" || m?.role === "assistant") && typeof m?.content === "string"
          )
          .slice(-6)
      : [];

    if (!message || message.length > 1500) {
      return NextResponse.json({ fallback: true });
    }

    const siteBot = await findSiteChatbot();
    if (!siteBot || siteBot.status !== "READY") {
      return NextResponse.json({ fallback: true });
    }

    const hasEnabledDocs = siteBot.documents.some((d) => d.enabled && d.status === "READY");
    if (!hasEnabledDocs) {
      return NextResponse.json({ fallback: true });
    }

    const chunks = await retrieveRelevantChunks(siteBot.id, message);
    if (siteBot.restrictToContext && chunks.length === 0) {
      return NextResponse.json({
        reply:
          "I couldn't find that in Uveriq's knowledge base. Try rephrasing your question or explore the dashboard tabs.",
        sources: [],
        wasAnswered: false,
      });
    }

    const contextBlock = chunks
      .map((c, i) => `[Source ${i + 1}: ${c.filename}]\n${c.content}`)
      .join("\n\n");

    const systemPrompt = `${siteBot.systemPrompt}\n\n${
      contextBlock ? `Context:\n${contextBlock}` : "No matching context documents were found."
    }`;

    const reply = await generateChatCompletion(systemPrompt, history, message);
    const sources = [...new Set(chunks.map((c) => c.filename))];

    return NextResponse.json({
      reply,
      sources,
      wasAnswered: true,
    });
  } catch (err) {
    console.warn("[site-chat] Falling back to local mascot FAQs:", (err as any)?.message ?? err);
    return NextResponse.json({ fallback: true });
  }
}
