// ============================================================================
// FEATURE: Connect Remote MCP Server Modal
// 2-step flow:
// 1. Enter remote MCP server URL (+ optional auth headers JSON) -> Discover Tools
// 2. Select which discovered tools to import into this Tool Agent
// ============================================================================

"use client";

import { useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/lib/hooks/use-toast";
import { Server, CheckSquare, Square, ArrowLeft } from "lucide-react";
import type { ToolItem } from "./tool-definition-modal";

type DiscoveredTool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

type Props = {
  toolAgentId: string;
  open: boolean;
  onClose: () => void;
  onImported: (tools: ToolItem[]) => void;
};

export function McpServerModal({ toolAgentId, open, onClose, onImported }: Props) {
  const [step, setStep] = useState<"connect" | "select">("connect");
  const [serverUrl, setServerUrl] = useState("");
  const [headersJson, setHeadersJson] = useState("{}");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [serverInfo, setServerInfo] = useState<{ name?: string; version?: string } | null>(null);
  const [discovered, setDiscovered] = useState<DiscoveredTool[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  function reset() {
    setStep("connect");
    setError(null);
    setDiscovered([]);
    setSelected(new Set());
    setServerInfo(null);
  }

  function handleClose() {
    reset();
    onClose();
  }

  function parseHeaders(): Record<string, string> | null {
    if (!headersJson.trim()) return {};
    try {
      const parsed = JSON.parse(headersJson);
      if (typeof parsed !== "object" || Array.isArray(parsed) || parsed === null) {
        setError('Headers must be a JSON object, e.g. {"Authorization": "Bearer ..."}');
        return null;
      }
      return parsed as Record<string, string>;
    } catch {
      setError("Invalid JSON in headers");
      return null;
    }
  }

  async function handleDiscover(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!serverUrl.trim()) {
      setError("Enter your remote MCP server URL");
      return;
    }
    const headers = parseHeaders();
    if (!headers) return;

    setLoading(true);
    try {
      const res = await fetch(`/api/tool-agents/${toolAgentId}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "discover",
          serverUrl: serverUrl.trim(),
          headers,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to connect to MCP server");
        return;
      }

      const tools = (data.tools ?? []) as DiscoveredTool[];
      if (tools.length === 0) {
        setError("Connected to server, but it exposed 0 tools.");
        return;
      }

      setServerInfo(data.serverInfo ?? null);
      setDiscovered(tools);
      setSelected(new Set(tools.map((t) => t.name)));
      setStep("select");
    } catch {
      setError("Network error contacting MCP endpoint");
    } finally {
      setLoading(false);
    }
  }

  function toggleTool(name: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  async function handleImport() {
    setError(null);
    const headers = parseHeaders();
    if (!headers) return;

    const chosen = discovered.filter((t) => selected.has(t.name));
    if (chosen.length === 0) {
      setError("Select at least one tool to import");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`/api/tool-agents/${toolAgentId}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "import",
          serverUrl: serverUrl.trim(),
          headers,
          selectedTools: chosen,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to import MCP tools");
        return;
      }

      const imported = (data.imported ?? []) as ToolItem[];
      const skipped = data.skipped ?? 0;

      if (imported.length > 0) {
        onImported(imported);
        toast.success(
          `Imported ${imported.length} MCP tool${imported.length !== 1 ? "s" : ""}` +
            (skipped > 0 ? ` (${skipped} already connected)` : "")
        );
      } else {
        toast.success("All selected MCP tools were already connected");
      }

      handleClose();
    } catch {
      setError("Network error importing MCP tools");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      title={step === "connect" ? "Connect Remote MCP Server" : "Select MCP Tools to Import"}
    >
      {error && (
        <div className="mb-4 rounded-md border border-danger/20 bg-danger/10 p-3 text-xs text-danger">
          {error}
        </div>
      )}

      {step === "connect" ? (
        <form onSubmit={handleDiscover} className="space-y-4">
          <div className="rounded-md border border-line bg-surface-hover/40 p-3 text-xs text-muted flex items-start gap-2.5">
            <Server size={15} className="text-accent-2 shrink-0 mt-0.5" />
            <span>
              Connect any remote <strong>Streamable HTTP MCP server</strong> (JSON-RPC 2.0 or SSE).
              We&apos;ll auto-discover all tools via <code className="font-mono text-text">tools/list</code>.
            </span>
          </div>

          <div>
            <Label htmlFor="mcp-url">MCP Server URL</Label>
            <Input
              id="mcp-url"
              placeholder="https://your-mcp-server.example.com/mcp"
              value={serverUrl}
              onChange={(e) => setServerUrl(e.target.value)}
              className="mt-1 font-mono text-xs"
              required
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <Label htmlFor="mcp-headers">Auth Headers (JSON)</Label>
              <span className="text-[11px] text-muted">Optional</span>
            </div>
            <Textarea
              id="mcp-headers"
              value={headersJson}
              onChange={(e) => setHeadersJson(e.target.value)}
              rows={3}
              placeholder='{"Authorization": "Bearer your_token"}'
              className="mt-1 font-mono text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-line/50 pt-3">
            <Button type="button" variant="secondary" onClick={handleClose} disabled={loading}>
              Cancel
            </Button>
            <Button type="submit" loading={loading}>
              {loading ? "Discovering tools..." : "Discover Tools"}
            </Button>
          </div>
        </form>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs text-muted">
            <span className="truncate font-mono">
              {serverInfo?.name ? `${serverInfo.name}${serverInfo.version ? ` v${serverInfo.version}` : ""} · ` : ""}
              {serverUrl}
            </span>
            <button
              type="button"
              onClick={() => setSelected(selected.size === discovered.length ? new Set() : new Set(discovered.map((t) => t.name)))}
              className="shrink-0 text-accent hover:underline ml-2"
            >
              {selected.size === discovered.length ? "Clear all" : "Select all"}
            </button>
          </div>

          <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
            {discovered.map((tool) => {
              const checked = selected.has(tool.name);
              return (
                <button
                  key={tool.name}
                  type="button"
                  onClick={() => toggleTool(tool.name)}
                  className={`w-full text-left flex items-start gap-2.5 rounded-md border p-3 transition-colors ${
                    checked
                      ? "border-accent/50 bg-accent/5"
                      : "border-line bg-surface hover:border-line-hover"
                  }`}
                >
                  {checked ? (
                    <CheckSquare size={15} className="text-accent shrink-0 mt-0.5" />
                  ) : (
                    <Square size={15} className="text-muted shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-mono text-xs font-semibold text-text">{tool.name}</p>
                    <p className="mt-0.5 text-[11px] text-muted line-clamp-2">{tool.description}</p>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between border-t border-line/50 pt-3">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setStep("connect")}
              disabled={loading}
            >
              <ArrowLeft size={13} className="mr-1" /> Back
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" onClick={handleClose} disabled={loading}>
                Cancel
              </Button>
              <Button
                type="button"
                loading={loading}
                disabled={selected.size === 0}
                onClick={handleImport}
              >
                Import {selected.size} Tool{selected.size !== 1 ? "s" : ""}
              </Button>
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}
