// ============================================================================
// FEATURE: Tools List Component
// Displays attached custom/prebuilt tools, toggle switches, delete, and a
// dedicated "Ready-to-Use Tools" section for one-click free API connections.
// ============================================================================

"use client";

import { useState } from "react";
import {
  Plus,
  Trash2,
  Globe,
  Code2,
  CloudSun,
  MapPin,
  Coins,
  BookOpen,
  Newspaper,
  Library,
  Sparkles,
  Check,
  Server,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { toast } from "@/lib/hooks/use-toast";
import { ToolDefinitionModal, type ToolItem } from "./tool-definition-modal";
import { McpServerModal } from "./mcp-server-modal";
import { PREBUILT_TOOLS, type PrebuiltToolPreset } from "./prebuilt-tools";

type Props = {
  toolAgentId: string;
  initialTools: ToolItem[];
};

const PRESET_ICONS: Record<string, React.ReactNode> = {
  weather: <CloudSun size={16} className="text-accent" />,
  geocoding: <MapPin size={16} className="text-accent-2" />,
  currency: <Coins size={16} className="text-accent" />,
  wikipedia: <BookOpen size={16} className="text-accent-2" />,
  books: <Library size={16} className="text-accent" />,
  tech_news: <Newspaper size={16} className="text-accent-2" />,
};

export function ToolsList({ toolAgentId, initialTools }: Props) {
  const [tools, setTools] = useState<ToolItem[]>(initialTools);
  const [modalOpen, setModalOpen] = useState(false);
  const [mcpModalOpen, setMcpModalOpen] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [addingPresetId, setAddingPresetId] = useState<string | null>(null);

  const attachedNames = new Set(tools.map((t) => t.name));
  const mcpServers = Array.from(
    new Set(
      tools
        .filter((t) => t.url.includes("#mcp_tool="))
        .map((t) => t.url.split("#mcp_tool=")[0])
    )
  );

  async function handleAddPreset(preset: PrebuiltToolPreset) {
    setAddingPresetId(preset.id);
    try {
      const res = await fetch(`/api/tool-agents/${toolAgentId}/tools`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: preset.name,
          description: preset.description,
          method: preset.method,
          url: preset.url,
          paramsSchema: preset.paramsSchema,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? `Failed to connect ${preset.label}`);
        return;
      }

      setTools((prev) => [...prev, data.tool]);
      toast.success(`${preset.label} (${preset.provider}) connected — no API key needed!`);
    } catch {
      toast.error(`Network error adding ${preset.label}`);
    } finally {
      setAddingPresetId(null);
    }
  }

  async function handleToggle(toolId: string, currentEnabled: boolean) {
    setTogglingId(toolId);
    try {
      const res = await fetch(`/api/tool-agents/${toolAgentId}/tools/${toolId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !currentEnabled }),
      });

      if (!res.ok) {
        toast.error("Failed to toggle tool status");
        return;
      }

      setTools((prev) =>
        prev.map((t) => (t.id === toolId ? { ...t, enabled: !currentEnabled } : t))
      );
      toast.success(!currentEnabled ? "Tool enabled" : "Tool disabled");
    } catch {
      toast.error("Error updating tool status");
    } finally {
      setTogglingId(null);
    }
  }

  async function handleDelete(toolId: string, name: string) {
    if (!confirm(`Are you sure you want to remove the tool "${name}"?`)) return;

    setDeletingId(toolId);
    try {
      const res = await fetch(`/api/tool-agents/${toolAgentId}/tools/${toolId}`, {
        method: "DELETE",
      });

      if (!res.ok) {
        toast.error("Failed to delete tool");
        return;
      }

      setTools((prev) => prev.filter((t) => t.id !== toolId));
      toast.success("Tool removed");
    } catch {
      toast.error("Network error deleting tool");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-8">
      {/* ── Configured Tools ───────────────────────────────── */}
      <div>
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-medium text-text">
              Configured Tools{" "}
              <span className="text-sm font-normal text-muted">({tools.length})</span>
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              The AI model inspects these function signatures and invokes them when relevant.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => setMcpModalOpen(true)}>
              <Server size={15} className="mr-1.5" /> Add MCP Server
            </Button>
            <Button onClick={() => setModalOpen(true)}>
              <Plus size={16} className="mr-1.5" /> Add Custom Tool
            </Button>
          </div>
        </div>

        {mcpServers.length > 0 && (
          <div className="mt-4 rounded-lg border border-cyan-500/20 bg-cyan-500/5 px-4 py-3 text-xs text-muted flex flex-wrap items-center gap-2">
            <Server size={13} className="text-cyan-400 shrink-0" />
            <span className="font-medium text-text">Connected MCP servers:</span>
            {mcpServers.map((srv) => (
              <span
                key={srv}
                className="rounded border border-cyan-500/30 bg-surface px-2 py-0.5 font-mono text-[11px] text-cyan-300"
              >
                {srv}
              </span>
            ))}
          </div>
        )}

        {tools.length === 0 ? (
          <div className="mt-6 rounded-lg border border-dashed border-line bg-surface/50 p-8">
            <EmptyState
              icon={<Globe size={20} />}
              heading="No tools connected yet"
              description="Connect one of the free Ready-to-Use Tools below or add your own custom REST API endpoint."
              action={
                <Button onClick={() => setModalOpen(true)}>
                  Add custom tool
                </Button>
              }
            />
          </div>
        ) : (
          <div className="mt-5 space-y-3">
            {tools.map((tool) => (
              <div
                key={tool.id}
                className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4 transition-colors hover:border-line-hover sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-text">
                      {tool.name}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                        tool.url.startsWith("internal://rag/")
                          ? "bg-purple-500/10 text-purple-400 border border-purple-500/20"
                          : tool.url.includes("#mcp_tool=")
                          ? "bg-cyan-500/10 text-cyan-400 border border-cyan-500/20"
                          : tool.method === "GET"
                          ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                          : "bg-blue-500/10 text-blue-400 border border-blue-500/20"
                      }`}
                    >
                      {tool.url.startsWith("internal://rag/")
                        ? "RAG"
                        : tool.url.includes("#mcp_tool=")
                        ? "MCP"
                        : tool.method}
                    </span>
                    {!tool.enabled && (
                      <span className="rounded bg-muted/20 px-1.5 py-0.5 text-[10px] font-medium text-muted">
                        Disabled
                      </span>
                    )}
                  </div>

                  <p className="mt-1 text-xs text-muted leading-relaxed line-clamp-2">
                    {tool.description}
                  </p>

                  <div className="mt-2 flex items-center gap-4 text-[11px] text-muted font-mono">
                    <span className="truncate max-w-sm">{tool.url}</span>
                    <span className="flex items-center gap-1 opacity-70">
                      <Code2 size={12} />
                      {Object.keys(tool.paramsSchema?.properties ?? {}).length} params
                    </span>
                  </div>
                </div>

                {/* Action buttons */}
                <div className="flex items-center gap-3 self-end sm:self-center shrink-0 border-t border-line/40 pt-3 sm:border-0 sm:pt-0">
                  <label className="flex items-center gap-2 cursor-pointer text-xs text-muted">
                    <input
                      type="checkbox"
                      checked={tool.enabled}
                      disabled={togglingId === tool.id}
                      onChange={() => handleToggle(tool.id, tool.enabled)}
                      className="accent-accent cursor-pointer rounded"
                    />
                    <span>Enabled</span>
                  </label>

                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={deletingId === tool.id}
                    onClick={() => handleDelete(tool.id, tool.name)}
                    className="text-muted hover:text-danger hover:bg-danger/10"
                  >
                    <Trash2 size={14} />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Ready-to-Use Tools Section ─────────────────────── */}
      <div className="border-t border-line pt-7">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="flex items-center gap-2 font-display text-lg font-medium text-text">
              <Sparkles size={16} className="text-accent" /> Ready-to-Use Tools
            </h3>
            <p className="mt-0.5 text-xs text-muted">
              Free, public APIs with zero API key setup. Click connect to add any tool instantly.
            </p>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {PREBUILT_TOOLS.map((preset) => {
            const isConnected = attachedNames.has(preset.name);
            const isAdding = addingPresetId === preset.id;

            return (
              <div
                key={preset.id}
                className="flex flex-col justify-between rounded-lg border border-line bg-surface p-4 transition-colors hover:border-line-hover"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex h-8 w-8 items-center justify-center rounded-md bg-ink ring-1 ring-line">
                      {PRESET_ICONS[preset.id] ?? <Globe size={16} className="text-accent" />}
                    </div>
                    <span className="rounded-full border border-line bg-surface-hover px-2 py-0.5 text-[10px] font-medium text-muted">
                      {preset.category}
                    </span>
                  </div>

                  <p className="mt-3 text-sm font-semibold text-text">{preset.label}</p>
                  <p className="mt-0.5 font-mono text-[11px] text-muted">{preset.name}</p>
                  <p className="mt-1.5 text-xs text-muted leading-relaxed">
                    {preset.summary}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-line/50 pt-3">
                  <span className="text-[11px] text-muted">via {preset.provider}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant={isConnected ? "ghost" : "secondary"}
                    disabled={isConnected || isAdding}
                    loading={isAdding}
                    onClick={() => handleAddPreset(preset)}
                    className="h-7 px-2.5 text-xs"
                  >
                    {isConnected ? (
                      <>
                        <Check size={12} className="mr-1 text-emerald-400" /> Connected
                      </>
                    ) : (
                      <>
                        <Plus size={12} className="mr-1" /> Connect
                      </>
                    )}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <ToolDefinitionModal
        toolAgentId={toolAgentId}
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onSaved={(newTool) => setTools((prev) => [...prev, newTool])}
      />

      <McpServerModal
        toolAgentId={toolAgentId}
        open={mcpModalOpen}
        onClose={() => setMcpModalOpen(false)}
        onImported={(imported) => setTools((prev) => [...prev, ...imported])}
      />
    </div>
  );
}
