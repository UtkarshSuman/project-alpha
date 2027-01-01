// ============================================================================
// FEATURE: Hybrid Vector + Lexical Retrieval with Reciprocal Rank Fusion (RRF)
// Runs BOTH:
//   1. pgvector cosine similarity search (<=>) for semantic/embedding recall
//   2. Keyword / lexical matching (with camelCase/snake_case splitting) for
//      exact identifiers, numbers, and error codes
// Combines both ranked lists with Reciprocal Rank Fusion (k = 60) so exact
// terms and semantic matches reinforce each other instead of only falling
// back to keywords when vector search returns zero rows.
// ============================================================================

import { prisma } from "@/lib/db/prisma";
import { embedTexts } from "@/lib/ai/embeddings";

export type RetrievedChunk = {
  content: string;
  documentId: string;
  filename: string;
  similarity: number;
};

const SIMILARITY_THRESHOLD = 0.02;
const TOP_K = 5;
const CANDIDATE_K = 15;
const RRF_K = 60;

const STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "are", "was", "were",
  "have", "has", "had", "not", "but", "what", "when", "where", "which", "who",
  "how", "why", "can", "does", "into", "over", "after", "before", "under",
  "only", "each", "both", "more", "than", "then", "also", "been", "being",
  "they", "them", "their", "its", "your", "our", "all", "any", "per", "via",
  "using", "used", "use", "get", "set", "about", "there", "will", "would",
]);

type RawChunkRow = {
  id: string;
  content: string;
  documentId: string;
  filename: string;
  distance: number;
};

type RankedCandidate = {
  id: string;
  content: string;
  documentId: string;
  filename: string;
  similarity: number;
  rrfScore: number;
};

function tokenizeQuery(query: string): string[] {
  const expanded = query
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .toLowerCase();

  return [...new Set(expanded.split(/\s+/).filter((w) => w.length >= 2 && !STOPWORDS.has(w)))];
}

function tokenizeText(text: string): string {
  return text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .toLowerCase();
}

export async function retrieveRelevantChunks(
  chatbotId: string,
  query: string
): Promise<RetrievedChunk[]> {
  let vectorCandidates: Array<{
    id: string;
    content: string;
    documentId: string;
    filename: string;
    similarity: number;
  }> = [];

  let lexicalCandidates: Array<{
    id: string;
    content: string;
    documentId: string;
    filename: string;
    similarity: number;
    matches: number;
  }> = [];

  // 1. Primary leg: pgvector cosine similarity search
  try {
    const [queryEmbedding] = await embedTexts([query]);
    const vectorLiteral = `[${queryEmbedding.join(",")}]`;

    const results = await prisma.$queryRaw<RawChunkRow[]>`
      SELECT
        dc.id,
        dc.content,
        dc."documentId",
        d.filename,
        (dc.embedding <=> ${vectorLiteral}::vector) AS distance
      FROM "DocumentChunk" dc
      JOIN "Document" d ON d.id = dc."documentId"
      WHERE d."chatbotId" = ${chatbotId}
        AND d.enabled = true
        AND d.status IN ('READY', 'PENDING')
      ORDER BY dc.embedding <=> ${vectorLiteral}::vector
      LIMIT ${CANDIDATE_K}
    `;

    vectorCandidates = results
      .map((r) => ({
        id: r.id,
        content: r.content,
        documentId: r.documentId,
        filename: r.filename,
        similarity: Math.max(0, 1 - r.distance),
      }))
      .filter((r) => r.similarity >= SIMILARITY_THRESHOLD);
  } catch (err) {
    console.warn("Vector search fallback active:", err);
  }

  // 2. Lexical leg: exact keyword matching (identifiers, numbers, error codes)
  let readyChunksCount = 0;
  let fallbackSample: RetrievedChunk[] = [];
  try {
    const keywords = tokenizeQuery(query);
    const readyChunks = await prisma.documentChunk.findMany({
      where: {
        document: {
          chatbotId,
          enabled: true,
          status: { in: ["READY", "PENDING"] },
        },
      },
      include: {
        document: { select: { filename: true } },
      },
      take: 200,
    });

    readyChunksCount = readyChunks.length;
    if (readyChunks.length <= 15) {
      fallbackSample = readyChunks.slice(0, TOP_K).map((c) => ({
        content: c.content,
        documentId: c.documentId,
        filename: c.document.filename,
        similarity: 0.5,
      }));
    }

    if (keywords.length > 0 && readyChunks.length > 0) {
      lexicalCandidates = readyChunks
        .map((chunk) => {
          const normalized = tokenizeText(chunk.content);
          let matches = 0;
          for (const kw of keywords) {
            if (normalized.includes(kw)) matches++;
          }
          return {
            id: chunk.id,
            content: chunk.content,
            documentId: chunk.documentId,
            filename: chunk.document.filename,
            similarity:
              matches > 0
                ? Math.min(0.9, 0.4 + (matches / keywords.length) * 0.5)
                : 0,
            matches,
          };
        })
        .filter((s) => s.matches > 0)
        .sort((a, b) => b.matches - a.matches)
        .slice(0, CANDIDATE_K);
    }
  } catch (fallbackErr) {
    console.error("Lexical retrieval error:", fallbackErr);
  }

  // 3. Fuse both ranked lists via Reciprocal Rank Fusion (RRF)
  const fused = new Map<string, RankedCandidate>();

  for (let rank = 0; rank < vectorCandidates.length; rank++) {
    const c = vectorCandidates[rank];
    const existing = fused.get(c.id);
    const boost = 1 / (RRF_K + rank + 1);
    if (existing) {
      existing.rrfScore += boost;
      existing.similarity = Math.max(existing.similarity, c.similarity);
    } else {
      fused.set(c.id, {
        id: c.id,
        content: c.content,
        documentId: c.documentId,
        filename: c.filename,
        similarity: c.similarity,
        rrfScore: boost,
      });
    }
  }

  for (let rank = 0; rank < lexicalCandidates.length; rank++) {
    const c = lexicalCandidates[rank];
    const existing = fused.get(c.id);
    const boost = 1 / (RRF_K + rank + 1);
    if (existing) {
      existing.rrfScore += boost;
    } else {
      fused.set(c.id, {
        id: c.id,
        content: c.content,
        documentId: c.documentId,
        filename: c.filename,
        similarity: c.similarity,
        rrfScore: boost,
      });
    }
  }

  if (fused.size > 0) {
    return Array.from(fused.values())
      .sort((a, b) => b.rrfScore - a.rrfScore || b.similarity - a.similarity)
      .slice(0, TOP_K)
      .map(({ content, documentId, filename, similarity }) => ({
        content,
        documentId,
        filename,
        similarity,
      }));
  }

  // Small-KB safety net so chatbots with a tiny single document still stay grounded
  if (readyChunksCount > 0 && readyChunksCount <= 15) {
    return fallbackSample;
  }

  return [];
}
