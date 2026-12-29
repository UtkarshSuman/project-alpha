// ============================================================================
// FEATURE: Tool-calling chat engine
// Uses Groq's OpenAI-compatible `tools` API: the LLM is given a list of
// available functions (derived from ToolDefinition rows) and decides
// whether to call one, we execute the real HTTP request (through the
// SSRF guard), feed the result back, and get a final natural-language answer.
//
// Loop is capped at 3 rounds to prevent runaway tool-calling chains from
// one user message (cost + latency safety).
// ============================================================================

// ============================================================================
// FEATURE: Tool-calling chat engine — now with a streaming variant.
// Tool-execution rounds stay non-streamed (deciding which tool to call,
// running it); only the FINAL natural-language answer streams to the user.
// ============================================================================

import Groq from "groq-sdk";
import type { ChatCompletionTool } from "groq-sdk/resources/chat/completions";
import { assertUrlIsSafe } from "@/lib/security/ssrf-guard";
import { retrieveRelevantChunks } from "@/lib/ai/retrieve";
import { callMcpTool, parseMcpToolUrl } from "@/lib/ai/mcp-client";
import {
  generateGeminiCompletion,
  generateGeminiCompletionStream,
  generateGeminiToolTurn,
  hasGeminiApiKey,
  isFallbackEligibleError,
} from "@/lib/ai/chat-gemini";
import type { ToolDefinition } from "@prisma/client";

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
const DEFAULT_MODEL = process.env.GROQ_TOOL_MODEL || "openai/gpt-oss-120b";
const FALLBACK_GROQ_MODEL = process.env.GROQ_FALLBACK_MODEL || "openai/gpt-oss-20b";
const ALLOWED_FALLBACK_MODELS = new Set([
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
  "qwen/qwen3.8-27b",
  "allam-2-7b",
]);
const MAX_TOOL_ROUNDS = 3;
const FETCH_TIMEOUT_MS = 8000;
const MAX_RESPONSE_BYTES = 100_000; // 100KB cap on tool response size fed back to the LLM

function getToolGroqModelChain(primary: string): string[] {
  const models = [primary];
  if (FALLBACK_GROQ_MODEL && FALLBACK_GROQ_MODEL !== primary) {
    models.push(FALLBACK_GROQ_MODEL);
  }
  return models;
}

export type ToolStatusEvent =
  | { type: "thinking"; label: string }
  | { type: "tool_start"; tool: string; kind: "rag" | "mcp" | "api"; label: string }
  | { type: "tool_done"; tool: string; kind: "rag" | "mcp" | "api"; ok: boolean };

export type ToolExecutionOptions = {
  model?: string;
  temperature?: number;
  orgId?: string;
  onStatus?: (event: ToolStatusEvent) => void;
};

function getToolKind(tool: ToolDefinition): "rag" | "mcp" | "api" {
  if (tool.url.startsWith("internal://rag/")) return "rag";
  if (tool.url.includes("#mcp_tool=")) return "mcp";
  return "api";
}

function getToolStatusLabel(tool: ToolDefinition, kind: "rag" | "mcp" | "api"): string {
  if (kind === "rag") return "Searching knowledge base…";
  if (kind === "mcp") return `Running MCP tool: ${tool.name}…`;
  return `Calling ${tool.name}…`;
}

function resolveModel(requested?: string): string {
  if (requested && ALLOWED_FALLBACK_MODELS.has(requested)) return requested;
  return DEFAULT_MODEL;
}

function toOpenAiTool(t: ToolDefinition): ChatCompletionTool {
  return {
    type: "function" as const,
    function: {
      name: t.name,
      description: t.description,
      parameters: t.paramsSchema as Record<string, unknown>,
    },
  };
}

async function executeRagTool(chatbotId: string, args: Record<string, unknown>): Promise<string> {
  const query = String(args.query ?? args.question ?? args.q ?? "").trim();
  if (!query) {
    return "Error: a non-empty query parameter is required to search the knowledge base.";
  }

  const chunks = await retrieveRelevantChunks(chatbotId, query);
  if (chunks.length === 0) {
    return "No relevant information was found in the knowledge base for this query.";
  }

  return chunks
    .map(
      (c, i) =>
        `[Source ${i + 1}: ${c.filename} (${Math.round(c.similarity * 100)}% match)]\n${c.content}`
    )
    .join("\n\n")
    .slice(0, MAX_RESPONSE_BYTES);
}

async function executeTool(tool: ToolDefinition, args: Record<string, unknown>): Promise<string> {
  // 1. Built-in RAG knowledge base tool: internal://rag/<chatbotId>
  if (tool.url.startsWith("internal://rag/")) {
    const chatbotId = tool.url.slice("internal://rag/".length).trim();
    if (!chatbotId) {
      return "Error: invalid internal RAG knowledge base target.";
    }
    return executeRagTool(chatbotId, args);
  }

  // 2. Remote MCP server tool: https://server/mcp#mcp_tool=<toolName>
  const mcpTarget = parseMcpToolUrl(tool.url);
  if (mcpTarget) {
    const headers: Record<string, string> = {
      ...((tool.headers as Record<string, string> | null) ?? {}),
    };
    return callMcpTool(mcpTarget.serverUrl, mcpTarget.remoteToolName, args, headers);
  }

  await assertUrlIsSafe(tool.url); // throws if unsafe — caller catches and reports to LLM as a tool error

  const url = new URL(tool.url);
  const headers: Record<string, string> = {
    ...((tool.headers as Record<string, string> | null) ?? {}),
  };
  let body: string | undefined;
  if (tool.method === "GET") {
    Object.entries(args).forEach(([k, v]) => url.searchParams.set(k, String(v)));
  } else {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(args);
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url.toString(), {
      method: tool.method,
      headers,
      body,
      signal: controller.signal,
    });
    return (await res.text()).slice(0, MAX_RESPONSE_BYTES);
  } finally {
    clearTimeout(timeout);
  }
}

async function runSingleToolTurnWithFallback(
  messages: any[],
  toolSchemas: ChatCompletionTool[],
  primaryModel: string,
  temperature: number
): Promise<any> {
  let lastError: unknown;

  for (const model of getToolGroqModelChain(primaryModel)) {
    try {
      const completion = await groq.chat.completions.create({
        model,
        messages,
        tools: toolSchemas.length > 0 ? toolSchemas : undefined,
        tool_choice: toolSchemas.length > 0 ? "auto" : undefined,
        temperature,
        max_tokens: 800,
      });
      return completion.choices[0].message;
    } catch (err) {
      lastError = err;
      if (!isFallbackEligibleError(err)) throw err;
      console.warn(
        `[tool-chat] Model "${model}" failed/rate-limited during tool round; trying fallback:`,
        (err as any)?.message ?? err
      );
    }
  }

  if (hasGeminiApiKey()) {
    console.warn("[tool-chat] Falling back to Gemini for tool round.");
    return generateGeminiToolTurn(messages, toolSchemas, {
      temperature,
      maxTokens: 800,
    });
  }

  throw lastError;
}

async function runToolRounds(
  messages: any[],
  tools: ToolDefinition[],
  model: string,
  temperature: number,
  onStatus?: (event: ToolStatusEvent) => void
): Promise<{ messages: any[]; directContent: string | null }> {
  const toolSchemas = tools.map(toOpenAiTool);

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    onStatus?.({
      type: "thinking",
      label: round === 0 ? "Thinking…" : "Analyzing tool results…",
    });

    const assistantMsg = await runSingleToolTurnWithFallback(
      messages,
      toolSchemas,
      model,
      temperature
    );
    const toolCalls = assistantMsg.tool_calls;

    if (!toolCalls || toolCalls.length === 0) {
      // Reuse the model's already-generated answer directly instead of
      // re-calling Groq without tools (which both wastes tokens and triggers
      // Groq's "Tool choice is none, but model called a tool" 400 error).
      return { messages, directContent: assistantMsg.content ?? null };
    }

    messages.push(assistantMsg);

    for (const call of toolCalls) {
      const tool = tools.find((t) => t.name === call.function.name);
      let resultText: string;
      if (!tool) {
        resultText = `Error: tool "${call.function.name}" not found`;
        onStatus?.({
          type: "tool_done",
          tool: call.function.name,
          kind: "api",
          ok: false,
        });
      } else {
        const kind = getToolKind(tool);
        onStatus?.({
          type: "tool_start",
          tool: tool.name,
          kind,
          label: getToolStatusLabel(tool, kind),
        });
        let ok = true;
        try {
          const args = JSON.parse(call.function.arguments || "{}");
          resultText = await executeTool(tool, args);
        } catch (err: any) {
          ok = false;
          resultText = `Error calling tool: ${err.message}`;
        }
        onStatus?.({ type: "tool_done", tool: tool.name, kind, ok });
      }
      messages.push({ role: "tool", tool_call_id: call.id, content: resultText });
    }
  }

  return { messages, directContent: null }; // round cap hit — synthesize final answer
}

/**
 * Collapses tool_calls / tool messages into plain text context so the final
 * answer call cannot trigger Groq's "Tool choice is none, but model called a tool".
 */
function buildFinalSynthesisMessages(messages: any[]): any[] {
  const toolOutputs: string[] = [];
  const clean: any[] = [];

  for (const m of messages) {
    if (m.role === "tool") {
      toolOutputs.push(String(m.content ?? "").slice(0, 6000));
    } else if (m.role === "assistant" && m.tool_calls?.length) {
      // Skip raw tool_calls entries so the model isn't primed to emit another call
      continue;
    } else {
      clean.push(m);
    }
  }

  if (toolOutputs.length > 0) {
    clean.push({
      role: "system",
      content:
        "You have reached the maximum number of tool calls. Do NOT call any tools or output tool JSON. Using ONLY the retrieved tool results below, provide a clear, helpful answer to the user's question:\n\n" +
        toolOutputs.join("\n\n---\n\n"),
    });
  }

  return clean;
}

export async function generateToolChatCompletion(
  systemPrompt: string,
  history: { role: "user" | "assistant"; content: string }[],
  userMessage: string,
  tools: ToolDefinition[],
  options: ToolExecutionOptions = {}
): Promise<string> {
  const model = resolveModel(options.model);
  const temperature = options.temperature ?? 0.3;
  const messages: any[] = [
    { role: "system", content: systemPrompt },
    ...history,
    { role: "user", content: userMessage },
  ];
  const { messages: finalMessages, directContent } = await runToolRounds(
    messages,
    tools,
    model,
    temperature,
    options.onStatus
  );

  if (directContent !== null) {
    return directContent || "I'm not sure how to respond to that.";
  }

  const synthMessages = buildFinalSynthesisMessages(finalMessages);
  let lastError: unknown;
  for (const m of getToolGroqModelChain(model)) {
    try {
      const completion = await groq.chat.completions.create({
        model: m,
        messages: synthMessages,
        temperature,
        max_tokens: 800,
      });
      return completion.choices[0]?.message?.content ?? "I'm not sure how to respond to that.";
    } catch (err) {
      lastError = err;
      if (!isFallbackEligibleError(err)) throw err;
      console.warn(`[tool-chat] Synthesis model "${m}" failed/rate-limited; trying fallback.`);
    }
  }

  if (hasGeminiApiKey()) {
    const sys = synthMessages
      .filter((m) => m.role === "system")
      .map((m) => String(m.content))
      .join("\n\n");
    const conv = synthMessages
      .filter((m) => m.role === "user" || m.role === "assistant")
      .map((m) => ({ role: m.role as "user" | "assistant", content: String(m.content ?? "") }));
    const lastUser = conv.pop()?.content ?? userMessage;
    return generateGeminiCompletion(sys, conv, lastUser, { temperature, maxTokens: 800 });
  }

  throw lastError;
}

// FEATURE: Streaming variant — reuses the completed answer when tool rounds
// finish naturally, flattens tool outputs on round cap, and falls back across
// primary Groq -> Groq 20B -> Gemini even mid-stream.
export async function* generateToolChatCompletionStream(
  systemPrompt: string,
  history: { role: "user" | "assistant"; content: string }[],
  userMessage: string,
  tools: ToolDefinition[],
  options: ToolExecutionOptions = {}
): AsyncGenerator<string> {
  const model = resolveModel(options.model);
  const temperature = options.temperature ?? 0.3;
  const messages: any[] = [
    { role: "system", content: systemPrompt },
    ...history,
    { role: "user", content: userMessage },
  ];
  const { messages: finalMessages, directContent } = await runToolRounds(
    messages,
    tools,
    model,
    temperature,
    options.onStatus
  );

  if (directContent !== null) {
    if (directContent) yield directContent;
    return;
  }

  const synthMessages = buildFinalSynthesisMessages(finalMessages);
  let partialReply = "";
  let lastError: unknown;

  const buildSynthMsgs = () =>
    partialReply
      ? [
          ...synthMessages,
          { role: "assistant", content: partialReply },
          {
            role: "user",
            content:
              "Continue your previous response seamlessly from where it stopped. Do not repeat anything already written.",
          },
        ]
      : synthMessages;

  for (const m of getToolGroqModelChain(model)) {
    try {
      const stream = await groq.chat.completions.create({
        model: m,
        messages: buildSynthMsgs(),
        temperature,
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
        `[tool-chat] Synthesis stream "${m}" failed/rate-limited (partial=${partialReply.length} chars); trying fallback.`
      );
    }
  }

  if (hasGeminiApiKey()) {
    console.warn(`[tool-chat] Falling back to Gemini stream (partial=${partialReply.length} chars).`);
    const msgs = buildSynthMsgs();
    const sys = msgs
      .filter((m) => m.role === "system")
      .map((m) => String(m.content))
      .join("\n\n");
    const conv = msgs
      .filter((m) => m.role === "user" || m.role === "assistant")
      .map((m) => ({ role: m.role as "user" | "assistant", content: String(m.content ?? "") }));
    const lastUser = conv.pop()?.content ?? userMessage;
    yield* generateGeminiCompletionStream(sys, conv, lastUser, {
      temperature,
      maxTokens: 800,
    });
    return;
  }

  throw lastError;
}
