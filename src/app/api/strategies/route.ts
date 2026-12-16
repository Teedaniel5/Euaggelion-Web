import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { handle, ok } from "@/server/api";
import { STRATEGIES } from "@/server/strategies/definitions";
import { MQL5_CODE } from "@/server/strategies/mql5";
import { planFor } from "@/server/plans";

export async function GET() {
  return handle(async () => {
    const user = await requireUser();
    const [dbStrategies, activations] = await Promise.all([
      prisma.strategy.findMany(),
      prisma.strategyActivation.findMany({ where: { userId: user.id }, orderBy: { updatedAt: "desc" } }),
    ]);
    const enabledMap = new Map(dbStrategies.map((s) => [s.id, s.enabled]));
    const plan = planFor(user.subscription?.tier);
    const strategies = STRATEGIES.map((s) => ({
      ...s,
      mql5Code: MQL5_CODE[s.id] ?? null,
      enabled: enabledMap.get(s.id) ?? true,
      backtestSummary: dbStrategies.find((d) => d.id === s.id)?.backtestSummary ?? null,
    }));
    return ok({
      strategies,
      activations,
      plan: { tier: plan.tier, name: plan.name, maxActivations: plan.maxActivations, semiAuto: plan.semiAuto, fullAuto: plan.fullAuto, backtesting: plan.backtesting },
    });
  });
}
