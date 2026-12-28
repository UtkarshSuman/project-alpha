import { prisma } from "@/lib/db/prisma";
import { Plan } from "@prisma/client";
import { FREE_PLAN_ENABLED, FREE_PLAN_CHATBOT_LIMIT } from "./config";
import { PLAN_QUOTAS } from "./plans";

export const PLAN_RANK: Record<Plan, number> = {
  FREE: 0,
  STARTER: 1,
  PRO: 2,
  SCALE: 3,
};

/** Max total services allowed per plan (null = unlimited). */
export const PLAN_SERVICE_LIMITS: Record<Plan, number | null> = {
  FREE: FREE_PLAN_CHATBOT_LIMIT,
  STARTER: 5,
  PRO: null,
  SCALE: null,
};

export type ServiceLimitCheckResult =
  | { allowed: true; plan: Plan }
  | { allowed: false; error: string; plan: Plan };

/**
 * Checks whether an organization is permitted to create a new service (chatbot, tool agent, automation agent).
 *
 * Rules:
 * - PRO & SCALE: Unlimited services across all types.
 * - STARTER: Up to 5 services total.
 * - FREE: Up to FREE_PLAN_CHATBOT_LIMIT (default: 1) services total.
 *
 * Also ensures any existing services under the organization inherit the organization's current plan
 * and quota (both upgrades and downgrades).
 */
export async function checkServiceCreationLimit(orgId: string): Promise<ServiceLimitCheckResult> {
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { plan: true, planStatus: true, currentPeriodEnd: true },
  });

  const plan: Plan = org?.plan ?? "FREE";
  const quota = PLAN_QUOTAS[plan];

  // Keep all existing services aligned with the organization's current plan & quota
  await prisma.service.updateMany({
    where: {
      orgId,
      OR: [{ plan: { not: plan } }, { messageQuota: { not: quota } }],
    },
    data: {
      plan,
      messageQuota: quota,
      planStatus: org?.planStatus ?? undefined,
      currentPeriodEnd: org?.currentPeriodEnd ?? null,
    },
  });

  const limit = PLAN_SERVICE_LIMITS[plan];

  // PRO and SCALE tiers have unlimited services
  if (limit === null) {
    return { allowed: true, plan };
  }

  // FREE tier availability check
  if (plan === "FREE" && !FREE_PLAN_ENABLED) {
    return {
      allowed: false,
      plan: "FREE",
      error: "The Free plan is currently unavailable. Please upgrade to a paid plan to create a service.",
    };
  }

  const totalServices = await prisma.service.count({
    where: { orgId, status: { not: "INTERNAL" } },
  });
  if (totalServices >= limit) {
    const planLabel = plan.charAt(0) + plan.slice(1).toLowerCase();
    return {
      allowed: false,
      plan,
      error: `${planLabel} plan is limited to ${limit} service${limit === 1 ? "" : "s"} total across all types. Upgrade to Pro for unlimited services.`,
    };
  }

  return { allowed: true, plan };
}

export type SyncPlanOptions = {
  planStatus?: string | null;
  currentPeriodEnd?: Date | null;
  resetUsage?: boolean;
};

/**
 * Synchronizes all services of an organization to a specific plan and quota.
 */
export async function syncOrgServicesPlan(
  orgId: string,
  plan: Plan,
  options: SyncPlanOptions = {}
) {
  await prisma.service.updateMany({
    where: { orgId },
    data: {
      plan,
      messageQuota: PLAN_QUOTAS[plan],
      ...(options.planStatus !== undefined ? { planStatus: options.planStatus } : {}),
      ...(options.currentPeriodEnd !== undefined ? { currentPeriodEnd: options.currentPeriodEnd } : {}),
      ...(options.resetUsage ? { messagesUsedThisPeriod: 0 } : {}),
    },
  });
}

/**
 * Atomically applies a plan change to BOTH the Organization and all of its
 * Service records so quotas, plan tiers, statuses, and billing periods stay
 * consistent everywhere in the app.
 */
export async function applyOrgPlanChange(
  orgId: string,
  plan: Plan,
  options: SyncPlanOptions & {
    razorpaySubscriptionId?: string | null;
  } = {}
) {
  const quota = PLAN_QUOTAS[plan];

  await prisma.$transaction([
    prisma.organization.update({
      where: { id: orgId },
      data: {
        plan,
        messageQuota: quota,
        ...(options.razorpaySubscriptionId !== undefined
          ? { razorpaySubscriptionId: options.razorpaySubscriptionId }
          : {}),
        ...(options.planStatus !== undefined ? { planStatus: options.planStatus } : {}),
        ...(options.currentPeriodEnd !== undefined ? { currentPeriodEnd: options.currentPeriodEnd } : {}),
        ...(options.resetUsage ? { messagesUsedThisPeriod: 0 } : {}),
      },
    }),
    prisma.service.updateMany({
      where: { orgId },
      data: {
        plan,
        messageQuota: quota,
        ...(options.planStatus !== undefined ? { planStatus: options.planStatus } : {}),
        ...(options.currentPeriodEnd !== undefined ? { currentPeriodEnd: options.currentPeriodEnd } : {}),
        ...(options.resetUsage ? { messagesUsedThisPeriod: 0 } : {}),
      },
    }),
  ]);
}
