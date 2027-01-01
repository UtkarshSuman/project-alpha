// ============================================================================
// FEATURE: Platform Admin Dashboard Page (/admin)
// Hidden from navigation — accessed directly at /admin.
// Unauthenticated visitors are redirected to /login by the dashboard layout.
// Authenticated non-admin users receive a 404 (no admin surface exposed).
// ============================================================================

import fs from "node:fs";
import path from "node:path";
import { notFound } from "next/navigation";
import { getPlatformAdminContext } from "@/lib/auth/platform-admin";
import { AdminConsole } from "@/components/features/admin/admin-console";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const { admin } = await getPlatformAdminContext();

  if (!admin) {
    notFound();
  }

  let initialEvalReport = null;
  try {
    const resultsPath = path.join(process.cwd(), "evals", "results", "latest.json");
    if (fs.existsSync(resultsPath)) {
      initialEvalReport = JSON.parse(fs.readFileSync(resultsPath, "utf-8"));
    }
  } catch {
    initialEvalReport = null;
  }

  return (
    <AdminConsole
      adminEmail={admin.email}
      authorizedBy={admin.authorizedBy}
      initialEvalReport={initialEvalReport}
    />
  );
}
