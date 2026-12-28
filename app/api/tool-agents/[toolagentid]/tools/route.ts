// FEATURE: Manage individual API tools attached to a Tool Chatbot
// CRUD for individual tool definitions
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireOrg, UnauthorizedError } from "@/lib/auth/session";
import { z } from "zod";

type RouteParams = { params: Promise<{ toolagentid: string }> };

const toolUrlSchema = z
  .string()
  .min(1)
  .refine(
    (val) => {
      if (val.startsWith("internal://rag/")) {
        return /^internal:\/\/rag\/[a-zA-Z0-9_-]+$/.test(val);
      }
      try {
        const parsed = new URL(val);
        return parsed.protocol === "https:" || parsed.protocol === "http:";
      } catch {
        return false;
      }
    },
    { message: "Must be a valid http(s) URL or internal://rag/<chatbotId>" }
  );

const toolSchema = z.object({
  name: z.string().regex(/^[a-zA-Z0-9_]+$/, "Letters, numbers, underscores only").max(64),
  description: z.string().min(1).max(500),
  method: z.enum(["GET", "POST"]),
  url: toolUrlSchema,
  headers: z.record(z.string(), z.string()).optional(),
  paramsSchema: z.object({}).passthrough(), // JSON Schema object — validated loosely here
});

async function assertOwned(toolAgentId: string, orgId: string) {
  const agent = await prisma.toolAgent.findUnique({ where: { id: toolAgentId }, include: { service: true } });
  if (!agent || agent.service.orgId !== orgId) return null;
  return agent;
}

export async function GET(_req: Request, { params }: RouteParams) {
  try {
    const { toolagentid: toolAgentId } = await params;
    const { orgId } = await requireOrg();
    const agent = await assertOwned(toolAgentId, orgId);
    if (!agent) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const tools = await prisma.toolDefinition.findMany({
      where: { toolAgentId },
      orderBy: { createdAt: "asc" },
    });

    return NextResponse.json({ tools });
  } catch (err) {
    if (err instanceof UnauthorizedError) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    console.error(err);
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}

export async function POST(req: Request, { params }: RouteParams) {
  try {
    const { toolagentid: toolAgentId } = await params;
    const { orgId } = await requireOrg();
    const agent = await assertOwned(toolAgentId, orgId);
    if (!agent) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const body = await req.json().catch(() => null);
    const parsed = toolSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }

    // Security: ensure internal RAG tool points to a chatbot owned by this org
    if (parsed.data.url.startsWith("internal://rag/")) {
      const targetChatbotId = parsed.data.url.slice("internal://rag/".length);
      const chatbot = await prisma.chatbot.findUnique({
        where: { id: targetChatbotId },
        select: { orgId: true },
      });
      if (!chatbot || chatbot.orgId !== orgId) {
        return NextResponse.json({ error: "Referenced knowledge base chatbot not found" }, { status: 404 });
      }
    }

    const tool = await prisma.toolDefinition.create({
      data: {
        toolAgentId,
        name: parsed.data.name,
        description: parsed.data.description,
        method: parsed.data.method,
        url: parsed.data.url,
        headers: (parsed.data.headers ?? undefined) as any,
        paramsSchema: parsed.data.paramsSchema as any,
      },
    });

    return NextResponse.json({ tool }, { status: 201 });
  } catch (err) {
    if (err instanceof UnauthorizedError) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    console.error(err);
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}