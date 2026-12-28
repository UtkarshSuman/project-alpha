// ============================================================================
// FEATURE: Manage a single document inside a Tool Agent's own isolated RAG KB.
// PATCH  /api/tool-agents/:toolagentid/documents/:documentid -> toggle enabled
// DELETE /api/tool-agents/:toolagentid/documents/:documentid -> delete doc
// ============================================================================

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireOrg, UnauthorizedError } from "@/lib/auth/session";
import { getToolAgentKnowledgeBaseId } from "@/lib/ai/tool-agent-kb";
import { z } from "zod";

type RouteParams = { params: Promise<{ toolagentid: string; documentid: string }> };

const patchSchema = z.object({
  enabled: z.boolean(),
});

async function assertOwnedDocument(toolagentid: string, documentid: string, orgId: string) {
  const agent = await prisma.toolAgent.findUnique({
    where: { id: toolagentid },
    include: { service: { select: { orgId: true } } },
  });
  if (!agent || agent.service.orgId !== orgId) return null;

  const kbId = await getToolAgentKnowledgeBaseId(toolagentid);
  if (!kbId) return null;

  const doc = await prisma.document.findUnique({ where: { id: documentid } });
  if (!doc || doc.chatbotId !== kbId) return null;

  return doc;
}

export async function PATCH(req: Request, { params }: RouteParams) {
  try {
    const { toolagentid, documentid } = await params;
    const { orgId } = await requireOrg();
    const doc = await assertOwnedDocument(toolagentid, documentid, orgId);
    if (!doc) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const body = await req.json().catch(() => null);
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid input" }, { status: 400 });
    }

    const updated = await prisma.document.update({
      where: { id: documentid },
      data: { enabled: parsed.data.enabled },
    });

    return NextResponse.json({ document: updated });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    console.error(err);
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}

export async function DELETE(_req: Request, { params }: RouteParams) {
  try {
    const { toolagentid, documentid } = await params;
    const { orgId } = await requireOrg();
    const doc = await assertOwnedDocument(toolagentid, documentid, orgId);
    if (!doc) return NextResponse.json({ error: "Not found" }, { status: 404 });

    await prisma.document.delete({ where: { id: documentid } });
    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    console.error(err);
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}
