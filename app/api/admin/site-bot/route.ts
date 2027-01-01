// ============================================================================
// FEATURE: Admin API — Uveriq Website Chatbot Settings & Control
// GET  : returns (or provisions) the internal "site_guide" chatbot + docs
// PATCH: updates name, systemPrompt, welcomeMessage, guardrails, and status
// ============================================================================

import { NextResponse } from "next/server";
import { requirePlatformAdmin } from "@/lib/auth/platform-admin";
import { ForbiddenError, UnauthorizedError } from "@/lib/auth/session";
import { ensureSiteChatbot } from "@/lib/ai/site-chatbot";
import { prisma } from "@/lib/db/prisma";

export const dynamic = "force-dynamic";

function handleAuthError(err: unknown) {
  if (err instanceof UnauthorizedError) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }
  if (err instanceof ForbiddenError) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  return null;
}

export async function GET() {
  try {
    const admin = await requirePlatformAdmin();
    const bot = await ensureSiteChatbot(admin.orgId);
    return NextResponse.json({ chatbot: bot });
  } catch (err) {
    const authRes = handleAuthError(err);
    if (authRes) return authRes;
    console.error("[admin/site-bot GET]", err);
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  }
}

export async function PATCH(req: Request) {
  try {
    const admin = await requirePlatformAdmin();
    const bot = await ensureSiteChatbot(admin.orgId);
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const data: Record<string, unknown> = {};
    if (typeof body.name === "string" && body.name.trim()) {
      data.name = body.name.trim().slice(0, 120);
    }
    if (typeof body.systemPrompt === "string") {
      data.systemPrompt = body.systemPrompt.trim().slice(0, 4000);
    }
    if (typeof body.welcomeMessage === "string") {
      data.welcomeMessage = body.welcomeMessage.trim().slice(0, 600);
    }
    if (typeof body.restrictToContext === "boolean") {
      data.restrictToContext = body.restrictToContext;
    }
    if (typeof body.leadCaptureEnabled === "boolean") {
      data.leadCaptureEnabled = body.leadCaptureEnabled;
    }
    if (body.status === "READY" || body.status === "DRAFT") {
      data.status = body.status;
    }

    const updated = await prisma.chatbot.update({
      where: { id: bot.id },
      data,
      include: {
        service: true,
        documents: {
          orderBy: { createdAt: "desc" },
          include: { _count: { select: { chunks: true } } },
        },
      },
    });

    return NextResponse.json({ chatbot: updated });
  } catch (err) {
    const authRes = handleAuthError(err);
    if (authRes) return authRes;
    console.error("[admin/site-bot PATCH]", err);
    return NextResponse.json({ error: "Failed to update website chatbot" }, { status: 500 });
  }
}
