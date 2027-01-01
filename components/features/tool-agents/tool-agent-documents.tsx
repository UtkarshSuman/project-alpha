// ============================================================================
// FEATURE: Tool Agent Documents Panel (isolated RAG knowledge base)
// Upload, list, toggle enable/disable, and delete PDF/TXT documents that
// belong EXCLUSIVELY to this Tool Agent (never shared with other chatbots).
// ============================================================================

"use client";

import { useRef, useState } from "react";
import { Upload, FileText, Trash2, Database } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { toast } from "@/lib/hooks/use-toast";

export type ToolAgentDocumentItem = {
  id: string;
  filename: string;
  fileType: string;
  charCount: number;
  status: string;
  errorMessage?: string | null;
  enabled: boolean;
  createdAt: string | Date;
};

type Props = {
  toolAgentId: string;
  initialDocuments: ToolAgentDocumentItem[];
};

export function ToolAgentDocuments({ toolAgentId, initialDocuments }: Props) {
  const [documents, setDocuments] = useState<ToolAgentDocumentItem[]>(initialDocuments);
  const [uploading, setUploading] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch(`/api/tool-agents/${toolAgentId}/documents`, {
        method: "POST",
        body: formData,
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Failed to upload document");
        return;
      }

      setDocuments((prev) => [data.document, ...prev]);
      toast.success(`Uploaded "${file.name}" to this agent's knowledge base`);
    } catch {
      toast.error("Network error uploading document");
    } finally {
      setUploading(false);
    }
  }

  async function handleToggle(doc: ToolAgentDocumentItem) {
    setTogglingId(doc.id);
    try {
      const res = await fetch(`/api/tool-agents/${toolAgentId}/documents/${doc.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !doc.enabled }),
      });

      if (!res.ok) {
        toast.error("Failed to update document status");
        return;
      }

      setDocuments((prev) =>
        prev.map((d) => (d.id === doc.id ? { ...d, enabled: !doc.enabled } : d))
      );
      toast.success(!doc.enabled ? "Document enabled" : "Document disabled");
    } catch {
      toast.error("Network error updating document");
    } finally {
      setTogglingId(null);
    }
  }

  async function handleDelete(doc: ToolAgentDocumentItem) {
    if (!confirm(`Delete "${doc.filename}" from this tool agent?`)) return;

    setDeletingId(doc.id);
    try {
      const res = await fetch(`/api/tool-agents/${toolAgentId}/documents/${doc.id}`, {
        method: "DELETE",
      });

      if (!res.ok) {
        toast.error("Failed to delete document");
        return;
      }

      setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
      toast.success("Document deleted");
    } catch {
      toast.error("Network error deleting document");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-lg font-medium text-text">
            Agent Documents{" "}
            <span className="text-sm font-normal text-muted">({documents.length})</span>
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            Private RAG knowledge base for this Tool Agent only. Uploading a PDF, TXT, CSV, TSV, MD, or JSON file automatically enables{" "}
            <code className="font-mono text-text">search_knowledge_base</code>.
          </p>
        </div>

        <div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.txt,.csv,.tsv,.md,.markdown,.json,application/pdf,text/plain,text/csv,text/tab-separated-values,text/markdown,application/json"
            onChange={handleFileChange}
            className="hidden"
          />
          <Button
            type="button"
            loading={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={15} className="mr-1.5" />
            {uploading ? "Uploading & indexing..." : "Upload Document"}
          </Button>
        </div>
      </div>

      {documents.length === 0 ? (
        <div className="mt-6 rounded-lg border border-dashed border-line bg-surface/50 p-8">
          <EmptyState
            icon={<Database size={20} />}
            heading="No documents uploaded to this agent"
            description="Upload PDF, TXT, CSV, TSV, MD, or JSON files here. These documents are completely isolated to this Tool Agent and never appear in other chatbots."
            action={
              <Button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                loading={uploading}
              >
                Upload your first document
              </Button>
            }
          />
        </div>
      ) : (
        <div className="mt-6 space-y-2.5">
          {documents.map((doc) => (
            <div
              key={doc.id}
              className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-ink ring-1 ring-line text-accent-2">
                  <FileText size={16} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-medium text-text">{doc.filename}</p>
                    <Badge status={doc.status} />
                  </div>
                  <p className="mt-0.5 text-xs text-muted font-mono">
                    {doc.fileType.toUpperCase()} · {doc.charCount.toLocaleString()} chars ·{" "}
                    {new Date(doc.createdAt).toLocaleDateString()}
                  </p>
                  {doc.errorMessage && (
                    <p className="mt-1 text-xs text-danger">{doc.errorMessage}</p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-3 self-end sm:self-center shrink-0">
                <label className="flex items-center gap-2 cursor-pointer text-xs text-muted">
                  <input
                    type="checkbox"
                    checked={doc.enabled}
                    disabled={togglingId === doc.id}
                    onChange={() => handleToggle(doc)}
                    className="accent-accent cursor-pointer rounded"
                  />
                  <span>Enabled</span>
                </label>

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={deletingId === doc.id}
                  onClick={() => handleDelete(doc)}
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
  );
}
