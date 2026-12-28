// ============================================================================
// FEATURE: Remote MCP Server discovery & tool import for Tool Agents.
// POST /api/tool-agents/:toolagentid/mcp
//   - mode: "discover" -> connects via JSON-RPC 2.0, runs initialize + tools/list
//   - mode: "import"   -> saves selected MCP tools as ToolDefinition rows
// ============================================================================

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireOrg, UnauthorizedError } from "@/lib/auth/session";
import {
  discoverMcpTools,
  encodeMcpToolUrl,
  sanitizeToolFunctionName,
} from "@/lib/ai/mcp-client";
import { z } from "zod";

type RouteParams = { params: Promise<{ toolagentid: string }> };

const mcpRequestSchema = z.object({
  mode: z.enum(["discover", "import"]),
  serverUrl: z
    .string()
    .url("Must be a valid http(s) URL")
    .refine(
      (val) => val.startsWith("https://") || val.startsWith("http://"),
      "Only http:// and https:// MCP server URLs are supported"
    ),
  headers: z.record(z.string(), z.string()).optional(),
  selectedTools: z
    .array(
      z.object({
        name: z.string().min(1),
        description: z.string().optional(),
        inputSchema: z.record(z.string(), z.unknown()).optional(),
      })
    )
    .optional(),
});

async function assertOwnedAgent(toolagentid: string, orgId: string) {
  const agent = await prisma.toolAgent.findUnique({
    where: { id: toolagentid },
    include: { service: { select: { orgId: true } } },
  });
  if (!agent || agent.service.orgId !== orgId) return null;
  return agent;
}

export async function POST(req: Request, { params }: RouteParams) {
  try {
    const { toolagentid } = await params;
    const { orgId } = await requireOrg();
    const agent = await assertOwnedAgent(toolagentid, orgId);
    if (!agent) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const body = await req.json().catch(() => null);
    const parsed = mcpRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid MCP request" },
        { status: 400 }
      );
    }

    const cleanServerUrl = parsed.data.serverUrl.split("#")[0].trim();
    const headers = parsed.data.headers ?? {};

    if (parsed.data.mode === "discover") {
      try {
        const { tools, serverInfo } = await discoverMcpTools(cleanServerUrl, headers);
        return NextResponse.json({ tools, serverInfo });
      } catch (mcpErr: any) {
        return NextResponse.json(
          { error: mcpErr?.message ?? "Failed to connect to MCP server" },
          { status: 400 }
        );
      }
    }

    // --- mode === "import" ---
    const selected = parsed.data.selectedTools ?? [];
    if (selected.length === 0) {
      return NextResponse.json(
        { error: "Select at least one MCP tool to import" },
        { status: 400 }
      );
    }

    const existingTools = await prisma.toolDefinition.findMany({
      where: { toolAgentId: toolagentid },
      select: { url: true, name: true },
    });
    const existingUrls = new Set(existingTools.map((t) => t.url));
    const existingNames = new Set(existingTools.map((t) => t.name));

    const imported: any[] = [];
    let skipped = 0;

    for (const tool of selected) {
      const encodedUrl = encodeMcpToolUrl(cleanServerUrl, tool.name);
      if (existingUrls.has(encodedUrl)) {
        skipped++;
        continue;
      }

      let fnName = sanitizeToolFunctionName(tool.name);
      if (existingNames.has(fnName)) {
        let suffix = 2;
        while (existingNames.has(`${fnName.slice(0, 60)}_${suffix}`)) {
          suffix++;
        }
        fnName = `${fnName.slice(0, 60)}_${suffix}`;
      }

      const created = await prisma.toolDefinition.create({
        data: {
          toolAgentId: toolagentid,
          name: fnName,
          description:
            tool.description?.trim().slice(0, 500) ||
            `Execute remote MCP tool "${tool.name}"`,
          method: "POST",
          url: encodedUrl,
          headers: Object.keys(headers).length > 0 ? (headers as any) : undefined,
          paramsSchema: (tool.inputSchema ?? { type: "object", properties: {} }) as any,
          enabled: true,
        },
      });

      existingUrls.add(encodedUrl);
      existingNames.add(fnName);
      imported.push(created);
    }

    return NextResponse.json({ imported, skipped }, { status: 201 });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    console.error(err);
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}
