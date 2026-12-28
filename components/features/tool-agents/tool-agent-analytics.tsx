// ============================================================================
// FEATURE: Tool Agent Analytics Panel
// Shows live conversation counts, message volume, token consumption,
// average latency, monthly quota bar, and recent conversations.
// ============================================================================

"use client";

import { MessageSquare, Activity, Clock, Cpu, Database, Wrench } from "lucide-react";
import { QuotaBar } from "@/components/dashboard/quota-bar";

export type ToolAgentAnalyticsData = {
  totalConversations: number;
  totalMessages: number;
  apiRequests: number;
  tokensIn: number;
  tokensOut: number;
  avgLatencyMs: number;
  messagesUsedThisPeriod: number;
  messageQuota: number;
  plan: string;
  activeToolsCount: number;
  ragToolsCount: number;
  recentConversations: Array<{
    id: string;
    sessionId: string;
    messageCount: number;
    lastMessage: string;
    createdAt: string;
  }>;
};

type Props = {
  analytics: ToolAgentAnalyticsData;
};

export function ToolAgentAnalytics({ analytics }: Props) {
  const totalTokens = analytics.tokensIn + analytics.tokensOut;

  return (
    <div className="space-y-6">
      {/* KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatBox
          label="Conversations"
          value={analytics.totalConversations.toLocaleString()}
          subtext="Unique chat sessions"
          icon={<MessageSquare size={15} className="text-accent" />}
        />
        <StatBox
          label="Total Messages"
          value={analytics.totalMessages.toLocaleString()}
          subtext="User + assistant turns"
          icon={<Activity size={15} className="text-accent-2" />}
        />
        <StatBox
          label="Avg Latency"
          value={analytics.avgLatencyMs > 0 ? `${analytics.avgLatencyMs} ms` : "—"}
          subtext={`${analytics.apiRequests} API call${analytics.apiRequests !== 1 ? "s" : ""}`}
          icon={<Clock size={15} className="text-accent" />}
        />
        <StatBox
          label="Tokens Used"
          value={totalTokens.toLocaleString()}
          subtext={`${analytics.tokensIn.toLocaleString()} in · ${analytics.tokensOut.toLocaleString()} out`}
          icon={<Cpu size={15} className="text-accent-2" />}
        />
      </div>

      {/* Quota & Capabilities Row */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-lg border border-line bg-surface p-5">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="font-display text-sm font-semibold text-text">Monthly Service Quota</h3>
              <p className="text-xs text-muted">
                Counts external API requests for this agent during the current billing cycle.
              </p>
            </div>
            <span className="rounded-full border border-accent/30 bg-accent/10 px-2.5 py-0.5 text-[10px] font-bold uppercase font-mono text-accent">
              {analytics.plan}
            </span>
          </div>
          <QuotaBar
            used={analytics.messagesUsedThisPeriod}
            quota={analytics.messageQuota}
            plan={analytics.plan}
          />
        </div>

        <div className="rounded-lg border border-line bg-surface p-5 space-y-3">
          <h3 className="font-display text-sm font-semibold text-text">Active Capabilities</h3>
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-2 text-muted">
              <Wrench size={13} className="text-accent" /> REST API Tools
            </span>
            <span className="font-mono font-semibold text-text">
              {Math.max(0, analytics.activeToolsCount - analytics.ragToolsCount)}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-2 text-muted">
              <Database size={13} className="text-accent-2" /> RAG Knowledge Bases
            </span>
            <span className="font-mono font-semibold text-text">{analytics.ragToolsCount}</span>
          </div>
        </div>
      </div>

      {/* Recent Conversations */}
      <div className="rounded-lg border border-line bg-surface p-5">
        <div className="mb-4">
          <h3 className="font-display text-sm font-semibold text-text">Recent Conversations</h3>
          <p className="text-xs text-muted">Latest sessions across Playground and API traffic.</p>
        </div>

        {analytics.recentConversations.length === 0 ? (
          <div className="rounded-md border border-dashed border-line bg-surface-hover/30 p-6 text-center text-xs text-muted">
            No conversations yet. Send a message in the Playground or via the API to see analytics here.
          </div>
        ) : (
          <div className="divide-y divide-line">
            {analytics.recentConversations.map((conv) => (
              <div
                key={conv.id}
                className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-text">
                    {conv.lastMessage || "Empty conversation"}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-muted">
                    session: {conv.sessionId.slice(0, 14)} · {conv.messageCount} message
                    {conv.messageCount !== 1 ? "s" : ""}
                  </p>
                </div>
                <span className="shrink-0 text-[11px] text-muted">
                  {new Date(conv.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function StatBox({
  label,
  value,
  subtext,
  icon,
}: {
  label: string;
  value: string;
  subtext: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-line bg-surface p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted">{label}</span>
        {icon}
      </div>
      <p className="mt-2 font-display text-2xl font-semibold text-text">{value}</p>
      <p className="mt-0.5 text-[11px] text-muted">{subtext}</p>
    </div>
  );
}
