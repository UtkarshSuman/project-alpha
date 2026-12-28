export const dynamic = "force-dynamic";

// ============================================================================
// FEATURE: Tool Agent detail page
// Loads agent data, attached tool definitions, RAG knowledge bases,
// live analytics, and scoped API keys.
// ============================================================================

import { notFound } from "next/navigation";
import { prisma } from "@/lib/db/prisma";
import { requireOrg } from "@/lib/auth/session";
import { getToolAgentKnowledgeBaseId } from "@/lib/ai/tool-agent-kb";
import { ToolAgentDetailClient } from "@/components/features/tool-agents/tool-agent-detail-client";

export default async function ToolAgentDetailPage({
  params,
}: {
  params: Promise<{ toolagentid: string }>;
}) {
  const { toolagentid } = await params;
  const { orgId } = await requireOrg();

  const agent = await prisma.toolAgent.findUnique({
    where: { id: toolagentid },
    include: {
      service: {
        include: {
          apiKeys: {
            where: { isActive: true },
            select: {
              id: true,
              name: true,
              keyPrefix: true,
              isActive: true,
              lastUsedAt: true,
              createdAt: true,
            },
            orderBy: { createdAt: "desc" },
          },
        },
      },
      tools: {
        orderBy: { createdAt: "asc" },
      },
    },
  });

  if (!agent || agent.service.orgId !== orgId) {
    notFound();
  }

  // Only load documents belonging EXCLUSIVELY to this Tool Agent's own isolated KB
  const ownKbId = await getToolAgentKnowledgeBaseId(agent.id);

  const [ownDocuments, totalConversations, totalMessages, recentConvRows, usageAgg] =
    await Promise.all([
      ownKbId
        ? prisma.document.findMany({
            where: { chatbotId: ownKbId },
            orderBy: { createdAt: "desc" },
            select: {
              id: true,
              filename: true,
              fileType: true,
              charCount: true,
              status: true,
              errorMessage: true,
              enabled: true,
              createdAt: true,
            },
          })
        : Promise.resolve([]),
      prisma.agentConversation.count({ where: { toolAgentId: agent.id } }),
      prisma.agentMessage.count({ where: { conversation: { toolAgentId: agent.id } } }),
      prisma.agentConversation.findMany({
        where: { toolAgentId: agent.id },
        orderBy: { createdAt: "desc" },
        take: 10,
        include: {
          _count: { select: { messages: true } },
          messages: {
            orderBy: { createdAt: "desc" },
            take: 1,
            select: { content: true },
          },
        },
      }),
      prisma.usageLog.aggregate({
        where: { apiKey: { serviceId: agent.serviceId } },
        _count: { id: true },
        _sum: { tokensIn: true, tokensOut: true },
        _avg: { latencyMs: true },
      }),
    ]);

  const enabledTools = agent.tools.filter((t) => t.enabled);
  const analytics = {
    totalConversations,
    totalMessages,
    apiRequests: usageAgg._count.id,
    tokensIn: usageAgg._sum.tokensIn ?? 0,
    tokensOut: usageAgg._sum.tokensOut ?? 0,
    avgLatencyMs: Math.round(usageAgg._avg.latencyMs ?? 0),
    messagesUsedThisPeriod: agent.service.messagesUsedThisPeriod,
    messageQuota: agent.service.messageQuota,
    plan: agent.service.plan,
    activeToolsCount: enabledTools.length,
    ragToolsCount: ownDocuments.filter((d) => d.enabled && d.status === "READY").length > 0 ? 1 : 0,
    recentConversations: recentConvRows.map((c) => ({
      id: c.id,
      sessionId: c.sessionId,
      messageCount: c._count.messages,
      lastMessage: c.messages[0]?.content ?? "",
      createdAt: c.createdAt.toISOString(),
    })),
  };

  return (
    <ToolAgentDetailClient
      agent={agent as any}
      documents={ownDocuments.map((d) => ({ ...d, createdAt: d.createdAt.toISOString() }))}
      analytics={analytics}
    />
  );
}
