// ============================================================================
// FEATURE: Admin API — Toggle or Delete Website Chatbot Document
// ============================================================================

import { NextResponse } from "next/server";
import { requirePlatformAdmin } from "@/lib/auth/platform-admin";
import { ForbiddenError, UnauthorizedError } from "@/lib/auth/session";
import { findSiteChatbot } from "@/lib/ai/site-chatbot";
import { prisma } from "@/lib/db/prisma";

type RouteParams = { params: Promise<{ documentid: string }> };

function handleAuthError(err: unknown) {
  if (err instanceof UnauthorizedError) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }
  if (err instanceof ForbiddenError) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  return null;
}

export async function PATCH(req: Request, { params }: RouteParams) {
  try {
    await requirePlatformAdmin();
    const { documentid } = await params;
    const siteBot = await findSiteChatbot();
    if (!siteBot) return NextResponse.json({ error: "Site chatbot not found" }, { status: 404 });

    const doc = await prisma.document.findFirst({
      where: { id: documentid, chatbotId: siteBot.id },
    });
    if (!doc) return NextResponse.json({ error: "Document not found" }, { status: 404 });

    const body = await req.json().catch(() => ({}));
    if (typeof body.enabled !== "boolean") {
      return NextResponse.json({ error: "enabled boolean is required" }, { status: 400 });
    }

    const updated = await prisma.document.update({
      where: { id: doc.id },
      data: { enabled: body.enabled },
      include: { _count: { select: { chunks: true } } },
    });

    return NextResponse.json({ document: updated });
  } catch (err) {
    const authRes = handleAuthError(err);
    if (authRes) return authRes;
    return NextResponse.json({ error: "Failed to update document" }, { status: 500 });
  }
}

export async function DELETE(_req: Request, { params }: RouteParams) {
  try {
    await requirePlatformAdmin();
    const { documentid } = await params;
    const siteBot = await findSiteChatbot();
    if (!siteBot) return NextResponse.json({ error: "Site chatbot not found" }, { status: 404 });

    const doc = await prisma.document.findFirst({
      where: { id: documentid, chatbotId: siteBot.id },
    });
    if (!doc) return NextResponse.json({ error: "Document not found" }, { status: 404 });

    await prisma.document.delete({ where: { id: doc.id } });
    return NextResponse.json({ deleted: true });
  } catch (err) {
    const authRes = handleAuthError(err);
    if (authRes) return authRes;
    return NextResponse.json({ error: "Failed to delete document" }, { status: 500 });
  }
}
