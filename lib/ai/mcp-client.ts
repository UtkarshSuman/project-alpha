// ============================================================================
// FEATURE: Remote MCP (Model Context Protocol) HTTP Client
// Zero extra dependencies — speaks standard JSON-RPC 2.0 over HTTP POST
// (Streamable HTTP transport, supporting both JSON and SSE responses).
// Every outbound request is checked with assertUrlIsSafe (SSRF guard).
// ============================================================================

import { assertUrlIsSafe } from "@/lib/security/ssrf-guard";

const MCP_TIMEOUT_MS = 10_000;
const MAX_MCP_RESPONSE_BYTES = 100_000;
const MCP_PROTOCOL_VERSION = "2024-11-05";

export type DiscoveredMcpTool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

export type McpServerInfo = {
  name?: string;
  version?: string;
};

type JsonRpcResponse = {
  jsonrpc?: string;
  id?: number | string | null;
  result?: any;
  error?: { code?: number; message?: string; data?: any };
};

export function encodeMcpToolUrl(serverUrl: string, remoteToolName: string): string {
  const cleanBase = serverUrl.split("#")[0];
  return `${cleanBase}#mcp_tool=${encodeURIComponent(remoteToolName)}`;
}

export function parseMcpToolUrl(
  rawUrl: string
): { serverUrl: string; remoteToolName: string } | null {
  const hashIdx = rawUrl.indexOf("#mcp_tool=");
  if (hashIdx === -1) return null;
  const serverUrl = rawUrl.slice(0, hashIdx);
  const remoteToolName = decodeURIComponent(rawUrl.slice(hashIdx + "#mcp_tool=".length));
  if (!serverUrl || !remoteToolName) return null;
  return { serverUrl, remoteToolName };
}

export function sanitizeToolFunctionName(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9_]/g, "_").replace(/^_+/, "").slice(0, 64);
  return cleaned || "mcp_tool";
}

function parseSseJsonRpc(bodyText: string): JsonRpcResponse | null {
  const lines = bodyText.split(/\r?\n/);
  let lastValid: JsonRpcResponse | null = null;

  for (const line of lines) {
    if (!line.startsWith("data:")) continue;
    const payload = line.slice(5).trim();
    if (!payload || payload === "[DONE]") continue;
    try {
      const parsed = JSON.parse(payload) as JsonRpcResponse;
      if (parsed && (parsed.result !== undefined || parsed.error !== undefined)) {
        lastValid = parsed;
      }
    } catch {
      // Ignore non-JSON SSE keepalives
    }
  }

  return lastValid;
}

async function sendRpc(
  serverUrl: string,
  payload: Record<string, unknown>,
  extraHeaders: Record<string, string> = {},
  sessionId?: string | null
): Promise<{ json: JsonRpcResponse | null; sessionId: string | null }> {
  await assertUrlIsSafe(serverUrl);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), MCP_TIMEOUT_MS);

  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...extraHeaders,
    };
    if (sessionId) {
      headers["Mcp-Session-Id"] = sessionId;
    }

    const res = await fetch(serverUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const nextSessionId = res.headers.get("mcp-session-id") ?? sessionId ?? null;

    if (!res.ok) {
      const errText = (await res.text().catch(() => "")).slice(0, 500);
      throw new Error(`MCP server returned HTTP ${res.status}: ${errText || res.statusText}`);
    }

    // Notifications (e.g. notifications/initialized) may return 202/204 with empty body
    if (res.status === 202 || res.status === 204) {
      return { json: null, sessionId: nextSessionId };
    }

    const contentType = res.headers.get("content-type") ?? "";
    const text = (await res.text()).slice(0, MAX_MCP_RESPONSE_BYTES);
    if (!text.trim()) {
      return { json: null, sessionId: nextSessionId };
    }

    let parsed: JsonRpcResponse | null = null;
    if (contentType.includes("text/event-stream")) {
      parsed = parseSseJsonRpc(text);
    } else {
      try {
        parsed = JSON.parse(text) as JsonRpcResponse;
      } catch {
        parsed = parseSseJsonRpc(text);
      }
    }

    if (parsed?.error) {
      throw new Error(
        `MCP error (${parsed.error.code ?? -1}): ${parsed.error.message ?? "Unknown error"}`
      );
    }

    return { json: parsed, sessionId: nextSessionId };
  } finally {
    clearTimeout(timeout);
  }
}

async function initSession(
  serverUrl: string,
  headers: Record<string, string>
): Promise<{ sessionId: string | null; serverInfo?: McpServerInfo }> {
  const initRes = await sendRpc(
    serverUrl,
    {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: "uveriq-tool-agent", version: "1.0.0" },
      },
    },
    headers
  );

  // Best-effort initialized notification (some servers ignore or require it)
  await sendRpc(
    serverUrl,
    { jsonrpc: "2.0", method: "notifications/initialized" },
    headers,
    initRes.sessionId
  ).catch(() => {});

  return {
    sessionId: initRes.sessionId,
    serverInfo: initRes.json?.result?.serverInfo,
  };
}

/**
 * Connects to a remote MCP server and retrieves its exposed tools via tools/list.
 */
export async function discoverMcpTools(
  serverUrl: string,
  headers: Record<string, string> = {}
): Promise<{ tools: DiscoveredMcpTool[]; serverInfo?: McpServerInfo }> {
  const { sessionId, serverInfo } = await initSession(serverUrl, headers);

  const listRes = await sendRpc(
    serverUrl,
    { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
    headers,
    sessionId
  );

  const rawTools = listRes.json?.result?.tools;
  if (!Array.isArray(rawTools)) {
    throw new Error("MCP server did not return a valid tools array from tools/list.");
  }

  const tools: DiscoveredMcpTool[] = rawTools
    .filter((t: any) => t && typeof t.name === "string")
    .map((t: any) => ({
      name: t.name,
      description:
        typeof t.description === "string" && t.description.trim()
          ? t.description.trim().slice(0, 500)
          : `Execute remote MCP tool "${t.name}"`,
      inputSchema:
        t.inputSchema && typeof t.inputSchema === "object"
          ? t.inputSchema
          : { type: "object", properties: {} },
    }));

  return { tools, serverInfo };
}

/**
 * Executes a single tool on a remote MCP server via tools/call.
 */
export async function callMcpTool(
  serverUrl: string,
  remoteToolName: string,
  args: Record<string, unknown>,
  headers: Record<string, string> = {}
): Promise<string> {
  const { sessionId } = await initSession(serverUrl, headers);

  const callRes = await sendRpc(
    serverUrl,
    {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: remoteToolName,
        arguments: args,
      },
    },
    headers,
    sessionId
  );

  const result = callRes.json?.result;
  if (!result) return "Tool completed with no output.";

  // Standard MCP content array: [{ type: "text", text: "..." }, ...]
  if (Array.isArray(result.content)) {
    const parts = result.content.map((item: any) => {
      if (item?.type === "text" && typeof item.text === "string") return item.text;
      return JSON.stringify(item);
    });
    return parts.join("\n").slice(0, MAX_MCP_RESPONSE_BYTES);
  }

  return JSON.stringify(result).slice(0, MAX_MCP_RESPONSE_BYTES);
}
