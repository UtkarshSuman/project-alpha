// ============================================================================
// FEATURE: Public widget config endpoint for Tool Agents
// GET /api/chat/tool/:serviceid/config
// Returns only display/branding fields (never system prompt or tool secrets).
// ============================================================================

export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { validateApiKey } from "@/lib/auth/api-key";
import { isOriginAllowed } from "@/lib/security/origin-check";

type RouteParams = { params: Promise<{ serviceid: string }> };

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  };
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders() });
}

export async function GET(req: Request, { params }: RouteParams) {
  const { serviceid: serviceId } = await params;
  const authHeader = req.headers.get("authorization");
  const rawKey = authHeader?.replace("Bearer ", "") ?? null;

  const apiKey = await validateApiKey(rawKey);
  if (!apiKey || apiKey.serviceId !== serviceId) {
    return NextResponse.json({ error: "Invalid API key" }, { status: 401, headers: corsHeaders() });
  }

  const toolAgent = await prisma.toolAgent.findUnique({
    where: { serviceId },
    select: {
      widgetTitle: true,
      widgetColor: true,
      welcomeMessage: true,
      allowedOrigins: true,
    },
  });

  if (!toolAgent) {
    return NextResponse.json({ error: "Agent not configured" }, { status: 404, headers: corsHeaders() });
  }

  const requestOrigin = req.headers.get("origin");
  if (!isOriginAllowed(toolAgent.allowedOrigins, requestOrigin)) {
    return NextResponse.json(
      { error: "This domain is not authorized." },
      { status: 403, headers: corsHeaders() }
    );
  }

  return NextResponse.json(
    {
      widgetTitle: toolAgent.widgetTitle,
      widgetColor: toolAgent.widgetColor,
      welcomeMessage: toolAgent.welcomeMessage,
    },
    { headers: { ...corsHeaders(), "Cache-Control": "no-store" } }
  );
}
