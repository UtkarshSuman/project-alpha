// ============================================================================
// FEATURE: Google Gemini Fallback LLM Client (zero extra dependencies)
// Used as the final fallback when Groq primary & 20B models hit rate limits
// (e.g. 429 / 8,000 TPM) or transient server errors.
// Supports:
// - Standard chat completion
// - SSE streaming chat completion
// - OpenAI-compatible tool-calling turn (functionDeclarations / functionCall)
// ============================================================================

const DEFAULT_GEMINI_MODEL = process.env.GEMINI_CHAT_MODEL || "gemini-2.5-flash";
const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta";

export type SimpleMessage = { role: "user" | "assistant"; content: string };

export type GeminiOptions = {
  model?: string;
  temperature?: number;
  maxTokens?: number;
};

export function hasGeminiApiKey(): boolean {
  return Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
}

function getApiKey(): string {
  const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!key) {
    throw new Error("Missing GEMINI_API_KEY for Gemini LLM fallback.");
  }
  return key;
}

function getModel(requested?: string): string {
  return (requested || DEFAULT_GEMINI_MODEL).replace(/^models\//, "");
}

function toGeminiContents(
  history: SimpleMessage[],
  userMessage: string
): Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> {
  const contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> = [];

  for (const m of history) {
    if (!m.content) continue;
    contents.push({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    });
  }

  contents.push({
    role: "user",
    parts: [{ text: userMessage }],
  });

  return contents;
}

export async function generateGeminiCompletion(
  systemPrompt: string,
  history: SimpleMessage[],
  userMessage: string,
  options: GeminiOptions = {}
): Promise<string> {
  const apiKey = getApiKey();
  const model = getModel(options.model);
  const url = `${GEMINI_API_BASE}/models/${model}:generateContent`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      ...(systemPrompt
        ? { systemInstruction: { parts: [{ text: systemPrompt }] } }
        : {}),
      contents: toGeminiContents(history, userMessage),
      generationConfig: {
        temperature: options.temperature ?? 0.3,
        maxOutputTokens: options.maxTokens ?? 800,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 400)}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };

  const text = data.candidates?.[0]?.content?.parts
    ?.map((p) => p.text ?? "")
    .join("");
  return text || "I'm not sure how to respond to that.";
}

export async function* generateGeminiCompletionStream(
  systemPrompt: string,
  history: SimpleMessage[],
  userMessage: string,
  options: GeminiOptions = {}
): AsyncGenerator<string> {
  const apiKey = getApiKey();
  const model = getModel(options.model);
  const url = `${GEMINI_API_BASE}/models/${model}:streamGenerateContent?alt=sse`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      ...(systemPrompt
        ? { systemInstruction: { parts: [{ text: systemPrompt }] } }
        : {}),
      contents: toGeminiContents(history, userMessage),
      generationConfig: {
        temperature: options.temperature ?? 0.3,
        maxOutputTokens: options.maxTokens ?? 800,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Gemini stream error (${res.status}): ${errText.slice(0, 400)}`);
  }

  if (!res.body) {
    const full = await generateGeminiCompletion(systemPrompt, history, userMessage, options);
    if (full) yield full;
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const parsed = JSON.parse(payload) as {
          candidates?: Array<{
            content?: { parts?: Array<{ text?: string }> };
          }>;
        };
        const text = parsed.candidates?.[0]?.content?.parts
          ?.map((p) => p.text ?? "")
          .join("");
        if (text) yield text;
      } catch {
        // Ignore partial or malformed SSE lines
      }
    }
  }
}

/**
 * Strips JSON Schema fields unsupported by Gemini's function parameter subset.
 */
function sanitizeSchemaForGemini(schema: any): any {
  if (!schema || typeof schema !== "object") {
    return { type: "object", properties: {} };
  }
  const allowedKeys = new Set([
    "type",
    "description",
    "properties",
    "required",
    "items",
    "enum",
  ]);
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(schema)) {
    if (!allowedKeys.has(k)) continue;
    if (k === "properties" && v && typeof v === "object") {
      const cleanProps: Record<string, any> = {};
      for (const [pk, pv] of Object.entries(v)) {
        cleanProps[pk] = sanitizeSchemaForGemini(pv);
      }
      out.properties = cleanProps;
    } else if (k === "items") {
      out.items = sanitizeSchemaForGemini(v);
    } else {
      out[k] = v;
    }
  }
  if (!out.type) out.type = "object";
  return out;
}

/**
 * Executes a single tool-calling turn using Gemini and returns an
 * OpenAI-compatible `{ content, tool_calls }` message shape so it drops
 * straight into lib/ai/tool-chat.ts.
 */
export async function generateGeminiToolTurn(
  messages: any[],
  openAiTools: any[],
  options: GeminiOptions = {}
): Promise<{
  role: "assistant";
  content: string | null;
  tool_calls?: Array<{
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }>;
}> {
  const apiKey = getApiKey();
  const model = getModel(options.model);
  const url = `${GEMINI_API_BASE}/models/${model}:generateContent`;

  const systemParts: string[] = [];
  const contents: any[] = [];
  const toolNameById = new Map<string, string>();

  for (const m of messages) {
    if (m.role === "system") {
      if (m.content) systemParts.push(String(m.content));
      continue;
    }
    if (m.role === "user") {
      contents.push({ role: "user", parts: [{ text: String(m.content ?? "") }] });
      continue;
    }
    if (m.role === "assistant") {
      const parts: any[] = [];
      if (m.content) parts.push({ text: String(m.content) });
      if (Array.isArray(m.tool_calls)) {
        for (const tc of m.tool_calls) {
          const fnName = tc?.function?.name;
          if (!fnName) continue;
          if (tc.id) toolNameById.set(tc.id, fnName);
          let parsedArgs: Record<string, unknown> = {};
          try {
            parsedArgs = JSON.parse(tc.function.arguments || "{}");
          } catch {
            parsedArgs = {};
          }
          parts.push({ functionCall: { name: fnName, args: parsedArgs } });
        }
      }
      if (parts.length > 0) contents.push({ role: "model", parts });
      continue;
    }
    if (m.role === "tool") {
      const fnName = toolNameById.get(m.tool_call_id) ?? "tool_result";
      contents.push({
        role: "user",
        parts: [
          {
            functionResponse: {
              name: fnName,
              response: { result: String(m.content ?? "") },
            },
          },
        ],
      });
    }
  }

  const functionDeclarations = openAiTools
    .filter((t) => t?.function?.name)
    .map((t) => ({
      name: t.function.name,
      description: t.function.description ?? "",
      parameters: sanitizeSchemaForGemini(t.function.parameters),
    }));

  const body: Record<string, any> = {
    contents,
    generationConfig: {
      temperature: options.temperature ?? 0.3,
      maxOutputTokens: options.maxTokens ?? 800,
    },
  };
  if (systemParts.length > 0) {
    body.systemInstruction = { parts: [{ text: systemParts.join("\n\n") }] };
  }
  if (functionDeclarations.length > 0) {
    body.tools = [{ functionDeclarations }];
  }

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Gemini tool turn error (${res.status}): ${errText.slice(0, 400)}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{
          text?: string;
          functionCall?: { name: string; args?: Record<string, unknown> };
        }>;
      };
    }>;
  };

  const parts = data.candidates?.[0]?.content?.parts ?? [];
  const textParts: string[] = [];
  const toolCalls: Array<{
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }> = [];

  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p.text) textParts.push(p.text);
    if (p.functionCall?.name) {
      toolCalls.push({
        id: `gemini_call_${Date.now()}_${i}`,
        type: "function",
        function: {
          name: p.functionCall.name,
          arguments: JSON.stringify(p.functionCall.args ?? {}),
        },
      });
    }
  }

  return {
    role: "assistant",
    content: textParts.length > 0 ? textParts.join("") : null,
    ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
  };
}

/**
 * Helper to detect Groq/LLM rate limit (429 / TPM) or transient errors
 * where falling back to another model should happen automatically.
 */
export function isFallbackEligibleError(err: any): boolean {
  const status = err?.status ?? err?.error?.status_code;
  const code = String(err?.code ?? err?.error?.code ?? "").toLowerCase();
  const message = String(err?.message ?? "").toLowerCase();

  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  if (
    code === "rate_limit_exceeded" ||
    code === "model_not_found" ||
    code === "model_decommissioned"
  ) {
    return true;
  }
  return (
    message.includes("rate limit") ||
    message.includes("rate_limit") ||
    message.includes("tokens per minute") ||
    message.includes("tpm") ||
    message.includes("quota") ||
    message.includes("overloaded") ||
    message.includes("429")
  );
}
