// ============================================================================
// FEATURE: Multi-provider Embeddings with Fast 100% Free Default
// All providers output 384-dimensional vectors to match pgvector vector(384).
// Supports:
// 1. "gemini": Gemini API (gemini-embedding-001, outputDimensionality: 384) via GEMINI_API_KEY
// 2. "openai": text-embedding-3-small (dimensions: 384) via OPENAI_API_KEY
// 3. "huggingface": all-MiniLM-L6-v2 via HF_TOKEN (only if explicitly set as provider)
// 4. "fast" / default: 100% FREE, instant 384-dimensional offline vectorizer
// ============================================================================

export async function embedTexts(texts: string[]): Promise<number[][]> {
  const explicitProvider = process.env.EMBEDDINGS_PROVIDER?.toLowerCase();

  // 1. Explicit Gemini, or auto-detected GEMINI_API_KEY when no provider is specified
  if (
    explicitProvider === "gemini" ||
    (!explicitProvider && (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY))
  ) {
    try {
      const { embedTexts } = await import("./embeddings-gemini");
      return await embedTexts(texts);
    } catch (geminiErr) {
      console.warn("Gemini embeddings failed, falling back to fast offline vectorizer:", geminiErr);
    }
  }

  // 2. Explicit or auto-detected OpenAI (paid tier)
  if (
    explicitProvider === "openai" ||
    (!explicitProvider && process.env.OPENAI_API_KEY)
  ) {
    try {
      const { embedTexts } = await import("./embeddings-openai");
      return await embedTexts(texts);
    } catch (openaiErr) {
      console.warn("OpenAI embeddings failed, falling back to fast vectorizer:", openaiErr);
    }
  }

  // 3. Explicit Hugging Face ONLY when user explicitly asks for it
  if (
    (explicitProvider === "huggingface" || explicitProvider === "hf") &&
    process.env.HF_TOKEN
  ) {
    try {
      const { embedTexts } = await import("./embeddings-huggingface");
      return await embedTexts(texts);
    } catch (hfErr) {
      console.warn(
        "Hugging Face inference error/no credits, falling back to fast offline vectorizer:",
        hfErr
      );
    }
  }

  // 4. Fast offline 384-dimensional vectorizer: 100% free, zero external API calls
  const { embedTexts } = await import("./embeddings-fast");
  return embedTexts(texts);
}