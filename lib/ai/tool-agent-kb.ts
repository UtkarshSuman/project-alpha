// ============================================================================
// FEATURE: Dedicated, isolated RAG knowledge base per Tool Agent.
// Uses an internal Chatbot record (memoryType: "tool_agent_kb") backed by an
// internal Service (status: "INTERNAL") so Tool Agents get their own private
// PDF/TXT documents with ZERO Prisma schema migration required.
// - Never appears in Simple / Short-Term / Long-Term Chatbots lists.
// - Excluded from billing service-creation limits.
// - Cleaned up automatically when the Tool Agent is deleted.
// ============================================================================

import { prisma } from "@/lib/db/prisma";

export const TOOL_AGENT_KB_MEMORY_TYPE = "tool_agent_kb";
export const INTERNAL_SERVICE_STATUS = "INTERNAL";
export const RAG_TOOL_URL_PREFIX = "internal://rag/";
export const DEFAULT_RAG_TOOL_NAME = "search_knowledge_base";

/**
 * Finds the dedicated internal RAG chatbot ID owned by a Tool Agent, if one
 * has already been created. Never returns regular chatbots.
 */
export async function getToolAgentKnowledgeBaseId(toolAgentId: string): Promise<string | null> {
  const ragTools = await prisma.toolDefinition.findMany({
    where: {
      toolAgentId,
      url: { startsWith: RAG_TOOL_URL_PREFIX },
    },
    select: { url: true },
  });

  for (const tool of ragTools) {
    const chatbotId = tool.url.slice(RAG_TOOL_URL_PREFIX.length).trim();
    if (!chatbotId) continue;

    const chatbot = await prisma.chatbot.findUnique({
      where: { id: chatbotId },
      select: { id: true, memoryType: true },
    });
    if (chatbot && chatbot.memoryType === TOOL_AGENT_KB_MEMORY_TYPE) {
      return chatbot.id;
    }
  }

  return null;
}

/**
 * Ensures a Tool Agent has its own isolated internal RAG chatbot AND an
 * attached `search_knowledge_base` tool pointing to it.
 */
export async function ensureToolAgentKnowledgeBase(toolAgentId: string, orgId: string): Promise<string> {
  const existingId = await getToolAgentKnowledgeBaseId(toolAgentId);
  if (existingId) {
    return existingId;
  }

  const agent = await prisma.toolAgent.findUnique({
    where: { id: toolAgentId },
    select: { id: true, name: true },
  });
  if (!agent) {
    throw new Error("Tool agent not found");
  }

  const internalService = await prisma.service.create({
    data: {
      orgId,
      type: "TOOL",
      name: `[KB] ${agent.name}`,
      status: INTERNAL_SERVICE_STATUS,
      plan: "FREE",
      messageQuota: 0,
    },
  });

  const kbChatbot = await prisma.chatbot.create({
    data: {
      orgId,
      serviceId: internalService.id,
      name: `${agent.name} Knowledge Base`,
      memoryType: TOOL_AGENT_KB_MEMORY_TYPE,
      status: "DRAFT",
    },
  });

  await prisma.toolDefinition.create({
    data: {
      toolAgentId: agent.id,
      name: DEFAULT_RAG_TOOL_NAME,
      description: `Search the documents uploaded specifically to the "${agent.name}" tool agent for grounded facts, policies, FAQs, or reference details.`,
      method: "GET",
      url: `${RAG_TOOL_URL_PREFIX}${kbChatbot.id}`,
      paramsSchema: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "The search query or topic to look up in this agent's documents",
          },
        },
        required: ["query"],
      },
      enabled: true,
    },
  });

  return kbChatbot.id;
}

/**
 * Deletes the hidden internal KB backing Service (and cascades its Chatbot,
 * Documents, and Chunks) when a Tool Agent is deleted.
 */
export async function deleteToolAgentKnowledgeBase(toolAgentId: string): Promise<void> {
  const kbId = await getToolAgentKnowledgeBaseId(toolAgentId);
  if (!kbId) return;

  const kb = await prisma.chatbot.findUnique({
    where: { id: kbId },
    select: { serviceId: true, memoryType: true },
  });
  if (kb && kb.memoryType === TOOL_AGENT_KB_MEMORY_TYPE) {
    await prisma.service.delete({ where: { id: kb.serviceId } }).catch(() => {});
  }
}
