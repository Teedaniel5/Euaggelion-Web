import { z } from "zod";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { handle, ok } from "@/server/api";
import { PLANS, planFor } from "@/server/plans";
import { audit } from "@/server/audit";
import { integrationStatus } from "@/server/env";

export async function GET() {
  return handle(async () => {
    const user = await requireUser();
    return ok({ plans: PLANS, current: user.subscription, payments: integrationStatus().payments });
  });
}

const schema = z.object({ tier: z.enum(["FREE_TRIAL", "BASIC", "PROFESSIONAL", "PREMIUM_AI"]) });

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireUser();
    const { tier } = schema.parse(await req.json());
    const payments = integrationStatus().payments;
    if (tier !== "FREE_TRIAL" && payments === "not_configured") {
      await audit({ userId: user.id, category: "SUBSCRIPTION", action: "checkout_blocked_no_provider", detail: { tier } });
      return ok(
        {
          error: "Payment processing is not configured on this deployment. Connect a payment provider (e.g. Stripe) to enable paid subscriptions. Your plan has not been changed.",
          paymentRequired: true,
        },
        { status: 402 }
      );
    }
    const subscription = await prisma.subscription.update({
      where: { userId: user.id },
      data: { tier, status: tier === "FREE_TRIAL" ? "TRIALING" : "ACTIVE", renewsAt: tier === "FREE_TRIAL" ? null : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) },
    });
    await audit({ userId: user.id, category: "SUBSCRIPTION", action: "plan_changed", detail: { tier } });
    return ok({ subscription });
  });
}
