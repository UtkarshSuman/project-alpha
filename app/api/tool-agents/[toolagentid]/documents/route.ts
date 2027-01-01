// ============================================================================
// FEATURE: Dedicated Documents API for a Tool Agent's OWN isolated RAG KB.
// GET  /api/tool-agents/:toolagentid/documents -> list this agent's documents
// POST /api/tool-agents/:toolagentid/documents -> upload PDF/TXT, ingest immediately
// ============================================================================

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireOrg, UnauthorizedError } from "@/lib/auth/session";
import { uploadToStorage } from "@/lib/storage";
import { inngest } from "@/lib/inngest/client";
import {
  getToolAgentKnowledgeBaseId,
  ensureToolAgentKnowledgeBase,
} from "@/lib/ai/tool-agent-kb";
import { nanoid } from "nanoid";

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const ALLOWED_MIME_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "text/plain": "txt",
  "text/csv": "csv",
  "application/csv": "csv",
  "text/tab-separated-values": "tsv",
  "text/markdown": "md",
  "text/x-markdown": "md",
  "application/json": "json",
};
const ALLOWED_EXTENSIONS: Record<string, string> = {
  pdf: "pdf",
  txt: "txt",
  csv: "csv",
  tsv: "tsv",
  md: "md",
  markdown: "md",
  json: "json",
};

function detectFileType(file: File): string | null {
  if (file.type && ALLOWED_MIME_TYPES[file.type]) {
    return ALLOWED_MIME_TYPES[file.type];
  }
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return ALLOWED_EXTENSIONS[ext] ?? null;
}

type RouteParams = { params: Promise<{ toolagentid: string }> };

async function assertOwnedAgent(toolagentid: string, orgId: string) {
  const agent = await prisma.toolAgent.findUnique({
    where: { id: toolagentid },
    include: { service: { select: { orgId: true } } },
  });
  if (!agent || agent.service.orgId !== orgId) return null;
  return agent;
}

export async function GET(_req: Request, { params }: RouteParams) {
  try {
    const { toolagentid } = await params;
    const { orgId } = await requireOrg();
    const agent = await assertOwnedAgent(toolagentid, orgId);
    if (!agent) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const kbId = await getToolAgentKnowledgeBaseId(toolagentid);
    if (!kbId) {
      return NextResponse.json({ documents: [] });
    }

    const documents = await prisma.document.findMany({
      where: { chatbotId: kbId },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({ documents });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    console.error(err);
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}

export async function POST(req: Request, { params }: RouteParams) {
  try {
    const { toolagentid } = await params;
    const { orgId } = await requireOrg();
    const agent = await assertOwnedAgent(toolagentid, orgId);
    if (!agent) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    if (!file) return NextResponse.json({ error: "No file provided" }, { status: 400 });

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json({ error: "File exceeds 10MB limit" }, { status: 400 });
    }

    const fileType = detectFileType(file);
    if (!fileType) {
      return NextResponse.json(
        { error: "Supported file types: PDF, TXT, CSV, TSV, MD, JSON" },
        { status: 400 }
      );
    }

    // Ensure this Tool Agent has its OWN isolated knowledge base & RAG tool
    const kbId = await ensureToolAgentKnowledgeBase(toolagentid, orgId);

    const buffer = Buffer.from(await file.arrayBuffer());
    const key = `tool-agents/${toolagentid}/documents/${nanoid()}-${file.name}`;

    try {
      await uploadToStorage(key, buffer, file.type);
    } catch (storageErr) {
      console.error("Storage upload failed:", storageErr);
      return NextResponse.json(
        { error: "Could not upload file to storage. Check storage configuration." },
        { status: 502 }
      );
    }

    const document = await prisma.document.create({
      data: {
        chatbotId: kbId,
        filename: file.name,
        storageUrl: key,
        fileType,
        status: "PENDING",
      },
    });

    inngest.send({ name: "document/uploaded", data: { documentId: document.id } }).catch(() => {});

    let finalDocument: any = document;
    try {
      const { processDocument } = await import("@/lib/ai/ingest");
      const ingestResult = await processDocument(document.id);
      if (ingestResult.success) {
        const refreshed = await prisma.document.findUnique({ where: { id: document.id } });
        if (refreshed) finalDocument = refreshed;
      }
    } catch (ingestErr) {
      console.warn("Direct tool-agent document ingestion warning:", ingestErr);
    }

    return NextResponse.json({ document: finalDocument }, { status: 201 });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    console.error(err);
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}
