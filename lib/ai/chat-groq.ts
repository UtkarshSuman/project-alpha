// ============================================================================
// FEATURE: LLM completion — FREE TIER via Groq with automatic 3-tier fallback:
//   1. Primary Groq model (GROQ_MODEL || "openai/gpt-oss-120b")
//   2. Fallback Groq 20B model (GROQ_FALLBACK_MODEL || "openai/gpt-oss-20b")
//   3. Fallback Google Gemini model (GEMINI_CHAT_MODEL || "gemini-2.5-flash")
// Handles rate limits (429 / 8,000 TPM) both before and mid-stream so chats
// never stop midway.
// ============================================================================

import Groq from "groq-sdk";
import {
  generateGeminiCompletion,
  generateGeminiCompletionStream,
  hasGeminiApiKey,
  isFallbackEligibleError,
} from "@/lib/ai/chat-gemini";

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
const PRIMARY_MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-120b";
const FALLBACK_GROQ_MODEL = process.env.GROQ_FALLBACK_MODEL || "openai/gpt-oss-20b";

function getGroqModelChain(): string[] {
  const models = [PRIMARY_MODEL];
  if (FALLBACK_GROQ_MODEL && FALLBACK_GROQ_MODEL !== PRIMARY_MODEL) {
    models.push(FALLBACK_GROQ_MODEL);
  }
  return models;
}

export async function generateChatCompletion(
  systemPrompt: string,
  conversationHistory: { role: "user" | "assistant"; content: string }[],
  userMessage: string
): Promise<string> {
  let lastError: unknown;

  for (const model of getGroqModelChain()) {
    try {
      const completion = await groq.chat.completions.create({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          ...conversationHistory,
          { role: "user", content: userMessage },
        ],
        temperature: 0.3,
        max_tokens: 800,
      });
      return completion.choices[0]?.message?.content ?? "I'm not sure how to respond to that.";
    } catch (err) {
      lastError = err;
      if (!isFallbackEligibleError(err)) throw err;
      console.warn(`[chat-groq] Model "${model}" failed/rate-limited; trying fallback:`, (err as any)?.message ?? err);
    }
  }

  if (hasGeminiApiKey()) {
    console.warn("[chat-groq] Falling back to Gemini for chat completion.");
    return generateGeminiCompletion(systemPrompt, conversationHistory, userMessage, {
      temperature: 0.3,
      maxTokens: 800,
    });
  }

  throw lastError;
}

// FEATURE: Streaming completion with mid-stream fallback continuation.
// If a provider fails before emitting any text, restarts seamlessly with the
// next model. If it fails mid-stream, continues from `partialReply`.
export async function* generateChatCompletionStream(
  systemPrompt: string,
  conversationHistory: { role: "user" | "assistant"; content: string }[],
  userMessage: string
): AsyncGenerator<string> {
  let partialReply = "";
  let lastError: unknown;

  const buildContinuation = () =>
    partialReply
      ? {
          history: [
            ...conversationHistory,
            { role: "user" as const, content: userMessage },
            { role: "assistant" as const, content: partialReply },
          ],
          prompt:
            "Continue your previous response seamlessly from where it stopped. Do not repeat anything already written.",
        }
      : {
          history: conversationHistory,
          prompt: userMessage,
        };

  for (const model of getGroqModelChain()) {
    const { history, prompt } = buildContinuation();
    try {
      const stream = await groq.chat.completions.create({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          ...history,
          { role: "user", content: prompt },
        ],
        temperature: 0.3,
        max_tokens: 800,
        stream: true,
      });

      for await (const chunk of stream) {
        const delta = chunk.choices[0]?.delta?.content;
        if (delta) {
          partialReply += delta;
          yield delta;
        }
      }
      return;
    } catch (err) {
      lastError = err;
      if (!isFallbackEligibleError(err)) throw err;
      console.warn(
        `[chat-groq] Stream model "${model}" failed/rate-limited (partial=${partialReply.length} chars); trying fallback:`,
        (err as any)?.message ?? err
      );
    }
  }

  if (hasGeminiApiKey()) {
    console.warn(
      `[chat-groq] Falling back to Gemini stream (partial=${partialReply.length} chars).`
    );
    const { history, prompt } = buildContinuation();
    yield* generateGeminiCompletionStream(systemPrompt, history, prompt, {
      temperature: 0.3,
      maxTokens: 800,
    });
    return;
  }

  throw lastError;
}