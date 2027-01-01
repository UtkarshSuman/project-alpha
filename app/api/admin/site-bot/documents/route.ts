// ============================================================================
// FEATURE: Admin API — Ingest Documents into Uveriq Website Chatbot
// Accepts PDF, TXT, CSV, TSV, MD/Markdown, and JSON files up to 10MB and runs
// the exact same file-type-aware ingestion pipeline (`processDocument`).
// ============================================================================

import { NextResponse } from "next/server";
import { requirePlatformAdmin } from "@/lib/auth/platform-admin";
import { ForbiddenError, UnauthorizedError } from "@/lib/auth/session";
import { ensureSiteChatbot } from "@/lib/ai/site-chatbot";
import { prisma } from "@/lib/db/prisma";
import { uploadToStorage } from "@/lib/storage";
import { processDocument } from "@/lib/ai/ingest";

export const dynamic = "force-dynamic";

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "text/plain",
  "text/csv",
  "text/tab-separated-values",
  "text/markdown",
  "application/json",
]);
const ALLOWED_EXTENSIONS = new Set(["pdf", "txt", "csv", "tsv", "md", "markdown", "json"]);

function detectFileType(file: File): string | null {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (ALLOWED_EXTENSIONS.has(ext)) return ext === "markdown" ? "md" : ext;
  if (file.type === "application/pdf") return "pdf";
  if (file.type === "text/csv") return "csv";
  if (file.type === "text/tab-separated-values") return "tsv";
  if (file.type === "text/markdown") return "md";
  if (file.type === "application/json") return "json";
  if (file.type === "text/plain") return "txt";
  return null;
}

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
    return NextResponse.json({ documents: bot.documents });
  } catch (err) {
    const authRes = handleAuthError(err);
    if (authRes) return authRes;
    return NextResponse.json({ error: "Failed to load documents" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const admin = await requirePlatformAdmin();
    const bot = await ensureSiteChatbot(admin.orgId);

    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    if (!file) {
      return NextResponse.json({ error: "No file provided" }, { status: 400 });
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json({ error: "File exceeds 10MB limit" }, { status: 400 });
    }

    const fileType = detectFileType(file);
    if (!fileType || (file.type && !ALLOWED_MIME_TYPES.has(file.type) && !ALLOWED_EXTENSIONS.has(fileType))) {
      return NextResponse.json(
        { error: "Supported file types: PDF, TXT, CSV, TSV, MD, JSON" },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const storageKey = `site-guide/${bot.id}/${Date.now()}-${safeName}`;
    const storageUrl = await uploadToStorage(storageKey, buffer, file.type || "application/octet-stream");

    const doc = await prisma.document.create({
      data: {
        chatbotId: bot.id,
        filename: file.name,
        storageUrl,
        fileType,
        status: "PENDING",
        enabled: true,
      },
    });

    let ingestResult: { strategy?: string; chunkCount?: number } = {};
    try {
      const res = await processDocument(doc.id);
      ingestResult = {
        strategy: (res as any)?.strategy,
        chunkCount: (res as any)?.chunkCount,
      };
    } catch (ingestErr: any) {
      console.error("[admin/site-bot/documents] ingest error:", ingestErr);
      await prisma.document.update({
        where: { id: doc.id },
        data: {
          status: "FAILED",
          errorMessage: String(ingestErr?.message ?? "Ingestion failed").slice(0, 400),
        },
      });
    }

    const updated = await prisma.document.findUnique({
      where: { id: doc.id },
      include: { _count: { select: { chunks: true } } },
    });

    return NextResponse.json({ document: updated, ingest: ingestResult }, { status: 201 });
  } catch (err) {
    const authRes = handleAuthError(err);
    if (authRes) return authRes;
    console.error("[admin/site-bot/documents POST]", err);
    return NextResponse.json({ error: "Upload failed" }, { status: 500 });
  }
}
