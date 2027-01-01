// ============================================================================
// FEATURE: Uveriq Website Chatbot ("site_guide") Helper
// Manages the single internal RAG Chatbot that powers Uveriq's own website
// mascot widget. Reuses the exact same Document + DocumentChunk + pgvector
// pipeline as customer chatbots, isolated via memoryType = "site_guide".
// ============================================================================

import { prisma } from "@/lib/db/prisma";

export const SITE_BOT_MEMORY_TYPE = "site_guide";
export const SITE_BOT_DEFAULT_NAME = "Uveriq Website Assistant";
export const SITE_BOT_DEFAULT_PROMPT =
  "You are Uveriq's official website assistant. Answer visitor questions concisely using only the provided context about Uveriq features, setup, pricing, APIs, and security. If the answer is not in the context, say you are not sure and suggest checking the dashboard or contacting support.";

export async function findSiteChatbot() {
  return prisma.chatbot.findFirst({
    where: { memoryType: SITE_BOT_MEMORY_TYPE },
    include: {
      service: true,
      documents: {
        orderBy: { createdAt: "desc" },
        include: { _count: { select: { chunks: true } } },
      },
    },
    orderBy: { createdAt: "asc" },
  });
}

export async function ensureSiteChatbot(orgId: string) {
  const existing = await findSiteChatbot();
  if (existing) return existing;

  const service = await prisma.service.create({
    data: {
      orgId,
      type: "RAG",
      name: SITE_BOT_DEFAULT_NAME,
      status: "INTERNAL",
      plan: "SCALE",
      messageQuota: 100000,
    },
  });

  return prisma.chatbot.create({
    data: {
      orgId,
      serviceId: service.id,
      name: SITE_BOT_DEFAULT_NAME,
      memoryType: SITE_BOT_MEMORY_TYPE,
      systemPrompt: SITE_BOT_DEFAULT_PROMPT,
      welcomeMessage:
        "Hi! I'm Uveriq's assistant. Ask me anything about chatbots, tool agents, MCP servers, RAG, API keys, or billing.",
      restrictToContext: true,
      leadCaptureEnabled: false,
      status: "READY",
      widgetTitle: "Uveriq Assistant",
    },
    include: {
      service: true,
      documents: {
        orderBy: { createdAt: "desc" },
        include: { _count: { select: { chunks: true } } },
      },
    },
  });
}
