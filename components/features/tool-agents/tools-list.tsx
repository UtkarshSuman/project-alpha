// ============================================================================
// FEATURE: Tools List Component
// Displays attached tools, toggle switches, parameter schema viewer, and delete.
// ============================================================================

"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus, Trash2, Globe, Code2, Database } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { toast } from "@/lib/hooks/use-toast";
import { ToolDefinitionModal, type ToolItem } from "./tool-definition-modal";

export type KnowledgeBaseOption = {
  id: string;
  name: string;
  docCount: number;
};

type Props = {
  toolAgentId: string;
  initialTools: ToolItem[];
  knowledgeBases?: KnowledgeBaseOption[];
};

export function ToolsList({ toolAgentId, initialTools, knowledgeBases = [] }: Props) {
  const [tools, setTools] = useState<ToolItem[]>(initialTools);
  const [modalOpen, setModalOpen] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [attachingKbId, setAttachingKbId] = useState<string | null>(null);

  const attachedKbUrls = new Set(tools.map((t) => t.url));

  async function handleAttachKnowledgeBase(kb: KnowledgeBaseOption) {
    setAttachingKbId(kb.id);
    const safeName = `rag_${kb.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "kb"}`.slice(0, 56);
    try {
      const res = await fetch(`/api/tool-agents/${toolAgentId}/tools`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: safeName,
          description: `Search the "${kb.name}" RAG knowledge base documents for grounded facts, policies, FAQs, or reference details.`,
          method: "GET",
          url: `internal://rag/${kb.id}`,
          paramsSchema: {
            type: "object",
            properties: {
              query: {
                type: "string",
                description: "The search question or topic to retrieve from the knowledge base",
              },
            },
            required: ["query"],
          },
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Failed to attach knowledge base");
        return;
      }

      setTools((prev) => [...prev, data.tool]);
      toast.success(`Connected "${kb.name}" knowledge base (RAG)`);
    } catch {
      toast.error("Network error attaching knowledge base");
    } finally {
      setAttachingKbId(null);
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
    <div>
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-display text-lg font-medium text-text">
            Configured Tools <span className="text-sm font-normal text-muted">({tools.length})</span>
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            The AI model inspects these function signatures and invokes them when relevant.
          </p>
        </div>

        <Button onClick={() => setModalOpen(true)}>
          <Plus size={16} className="mr-1.5" /> Add Tool
        </Button>
      </div>

      {/* RAG Knowledge Base Quick-Attach */}
      <div className="mt-5 rounded-lg border border-line bg-surface p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="flex items-center gap-1.5 text-sm font-medium text-text">
              <Database size={14} className="text-accent-2" /> Knowledge Base (RAG)
            </p>
            <p className="mt-0.5 text-xs text-muted">
              Connect a RAG chatbot&apos;s documents so this agent can combine document search with live API tools.
            </p>
          </div>
          <Link
            href="/chatbots"
            className="text-xs font-medium text-accent hover:underline shrink-0"
          >
            Manage documents →
          </Link>
        </div>

        {knowledgeBases.length === 0 ? (
          <p className="mt-3 text-xs text-muted">
            No RAG knowledge bases yet.{" "}
            <Link href="/chatbots?create=1" className="text-accent hover:underline">
              Create a chatbot & upload documents
            </Link>{" "}
            to attach it here.
          </p>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            {knowledgeBases.map((kb) => {
              const attached = attachedKbUrls.has(`internal://rag/${kb.id}`);
              return (
                <Button
                  key={kb.id}
                  type="button"
                  size="sm"
                  variant={attached ? "ghost" : "secondary"}
                  disabled={attached || attachingKbId === kb.id}
                  loading={attachingKbId === kb.id}
                  onClick={() => handleAttachKnowledgeBase(kb)}
                  className="text-xs"
                >
                  <Database size={12} className="mr-1.5" />
                  {kb.name} ({kb.docCount} doc{kb.docCount !== 1 ? "s" : ""})
                  {attached ? " · Connected" : " · Connect"}
                </Button>
              );
            })}
          </div>
        )}
      </div>

      {tools.length === 0 ? (
        <div className="mt-8 rounded-lg border border-dashed border-line bg-surface/50 p-8">
          <EmptyState
            icon={<Globe size={20} />}
            heading="No tools connected yet"
            description="Add an API endpoint (REST/JSON) that this agent can call during conversations."
            action={
              <Button onClick={() => setModalOpen(true)}>
                Add your first tool
              </Button>
            }
          />
        </div>
      ) : (
        <div className="mt-6 space-y-3">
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
                        : tool.method === "GET"
                        ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                        : "bg-blue-500/10 text-blue-400 border border-blue-500/20"
                    }`}
                  >
                    {tool.url.startsWith("internal://rag/") ? "RAG" : tool.method}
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

      <ToolDefinitionModal
        toolAgentId={toolAgentId}
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onSaved={(newTool) => setTools((prev) => [...prev, newTool])}
      />
    </div>
  );
}
