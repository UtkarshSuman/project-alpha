// ============================================================================
// FEATURE: Embeddings — Google Gemini API (Free Tier)
// Uses gemini-embedding-001 via Gemini REST API (:batchEmbedContents).
// Produces 384-dim vectors (via Matryoshka outputDimensionality: 384) to match
// the existing pgvector vector(384) column in prisma/schema.prisma.
// Zero extra dependencies — uses built-in fetch.
// ============================================================================

export const EMBEDDING_DIMENSIONS = 384;
const DEFAULT_GEMINI_EMBEDDING_MODEL = "gemini-embedding-001";

function l2Normalize(vec: number[]): number[] {
  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0));
  if (!norm) return vec;
  return vec.map((v) => v / norm);
}

export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];

  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    throw new Error(
      "Missing GEMINI_API_KEY in environment variables. Get a free key at https://aistudio.google.com/apikey"
    );
  }

  const model = process.env.GEMINI_EMBEDDING_MODEL || DEFAULT_GEMINI_EMBEDDING_MODEL;
  const modelPath = model.startsWith("models/") ? model : `models/${model}`;
  const url = `https://generativelanguage.googleapis.com/v1beta/${modelPath}:batchEmbedContents`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      requests: texts.map((text) => ({
        model: modelPath,
        content: {
          parts: [{ text }],
        },
        outputDimensionality: EMBEDDING_DIMENSIONS,
      })),
    }),
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Gemini embeddings error (${res.status}): ${errorText}`);
  }

  const data = (await res.json()) as {
    embeddings?: { values?: number[] }[];
  };

  if (!Array.isArray(data.embeddings) || data.embeddings.length !== texts.length) {
    throw new Error(
      `Unexpected Gemini embeddings response: expected ${texts.length} embeddings, got ${data.embeddings?.length ?? 0}`
    );
  }

  return data.embeddings.map((item, idx) => {
    const values = item?.values;
    if (!Array.isArray(values) || values.length !== EMBEDDING_DIMENSIONS) {
      throw new Error(
        `Unexpected Gemini embedding dimension at index ${idx}: expected ${EMBEDDING_DIMENSIONS}, got ${values?.length ?? 0}`
      );
    }
    return l2Normalize(values);
  });
}
