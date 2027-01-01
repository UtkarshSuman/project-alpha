// ============================================================================
// FEATURE: Platform Admin Authentication Guard
// Allows a manually created admin user (email/name/passwordHash in DB) to
// access /admin and /api/admin/* after logging in normally via NextAuth.
//
// Authorization passes when EITHER:
//   1. The signed-in user's email is listed in ADMIN_EMAILS (or ADMIN_EMAIL)
//      in .env / .env.local (comma-separated, case-insensitive).
//   2. ADMIN_EMAILS is not set AND the user has a Membership row with
//      role = "ADMIN" (lets you grant access purely in Postgres).
// ============================================================================

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth/auth-options";
import { prisma } from "@/lib/db/prisma";
import { ForbiddenError, UnauthorizedError } from "@/lib/auth/session";

export type PlatformAdminContext = {
  userId: string;
  orgId: string;
  email: string;
  name: string | null;
  authorizedBy: "env_allowlist" | "db_role";
};

function getConfiguredAdminEmails(): string[] {
  const raw = [process.env.ADMIN_EMAILS, process.env.ADMIN_EMAIL]
    .filter(Boolean)
    .join(",");
  return raw
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export async function getPlatformAdminContext(): Promise<{
  sessionExists: boolean;
  email: string | null;
  admin: PlatformAdminContext | null;
}> {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as any)?.id as string | undefined;
  const orgId = (session?.user as any)?.orgId as string | undefined;
  const email = session?.user?.email?.toLowerCase() ?? null;

  if (!userId || !orgId || !email) {
    return { sessionExists: Boolean(session), email, admin: null };
  }

  const allowlist = getConfiguredAdminEmails();
  if (allowlist.length > 0) {
    if (allowlist.includes(email)) {
      return {
        sessionExists: true,
        email,
        admin: {
          userId,
          orgId,
          email,
          name: session?.user?.name ?? null,
          authorizedBy: "env_allowlist",
        },
      };
    }
    return { sessionExists: true, email, admin: null };
  }

  // Fallback when ADMIN_EMAILS is unset: allow Membership.role === "ADMIN"
  try {
    const membership = await prisma.membership.findUnique({
      where: { userId_orgId: { userId, orgId } },
      select: { role: true },
    });
    if (membership?.role === "ADMIN") {
      return {
        sessionExists: true,
        email,
        admin: {
          userId,
          orgId,
          email,
          name: session?.user?.name ?? null,
          authorizedBy: "db_role",
        },
      };
    }
  } catch {
    // DB unreachable — cannot verify role fallback
  }

  return { sessionExists: true, email, admin: null };
}

export async function requirePlatformAdmin(): Promise<PlatformAdminContext> {
  const { sessionExists, admin } = await getPlatformAdminContext();
  if (!sessionExists) {
    throw new UnauthorizedError("Not authenticated");
  }
  if (!admin) {
    throw new ForbiddenError("Platform admin access required");
  }
  return admin;
}
