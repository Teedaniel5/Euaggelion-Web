import { z } from "zod";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { handle, ok } from "@/server/api";
import { ensureRiskSettings } from "@/server/risk";
import { audit } from "@/server/audit";
import { planFor } from "@/server/plans";

export async function GET() {
  return handle(async () => {
    const user = await requireUser();
    const settings = await ensureRiskSettings(user.id);
    return ok({ settings, plan: planFor(user.subscription?.tier) });
  });
}

const schema = z.object({
  riskPercentPerTrade: z.number().min(0.1).max(100).optional(),
  maxDailyLossPercent: z.number().min(0.5).max(100).optional(),
  maxTradesPerDay: z.number().int().min(1).max(500).optional(),
  maxSimultaneousPositions: z.number().int().min(1).max(50).optional(),
  maxLotSize: z.number().min(0.01).max(100).optional(),
  requireStopLoss: z.boolean().optional(),
  requireTakeProfit: z.boolean().optional(),
  maxDrawdownPercent: z.number().min(1).max(100).optional(),
  sessionStartHour: z.number().int().min(0).max(23).optional(),
  sessionEndHour: z.number().int().min(1).max(24).optional(),
});

export async function PUT(req: Request) {
  return handle(async () => {
    const user = await requireUser();
    const patch = schema.parse(await req.json());
    await ensureRiskSettings(user.id);
    const settings = await prisma.riskSettings.update({ where: { userId: user.id }, data: patch });
    await audit({ userId: user.id, category: "RISK", action: "risk_settings_updated", detail: patch });
    return ok({ settings });
  });
}
