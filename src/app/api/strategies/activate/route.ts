import { z } from "zod";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { handle, ok } from "@/server/api";
import { STRATEGY_MAP } from "@/server/strategies/definitions";
import { ensureRiskSettings } from "@/server/risk";
import { planFor } from "@/server/plans";
import { audit } from "@/server/audit";

const schema = z.object({
  strategyId: z.string(),
  mode: z.enum(["ANALYSIS_ONLY", "DEMO", "LIVE"]),
  instruments: z.array(z.string()).min(1),
  timeframe: z.string(),
  config: z.record(z.unknown()).default({}),
  setActive: z.boolean().default(true),
});

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireUser();
    const body = schema.parse(await req.json());
    const definition = STRATEGY_MAP.get(body.strategyId);
    if (!definition) return ok({ error: "Unknown strategy" }, { status: 404 });

    const dbStrategy = await prisma.strategy.findUnique({ where: { id: body.strategyId } });
    if (dbStrategy && !dbStrategy.enabled) {
      return ok({ error: "This strategy is currently disabled by administrators" }, { status: 403 });
    }
    if (!dbStrategy) {
      // Self-seed the catalog entry so the activation foreign key is satisfied
      // even if the strategy catalog has never been populated.
      await prisma.strategy.create({
        data: {
          id: definition.id,
          name: definition.name,
          tagline: definition.tagline,
          description: definition.description,
          methodology: definition.methodology,
          marketConditions: definition.marketConditions,
          instruments: definition.instruments,
          timeframes: definition.timeframes,
          indicators: definition.indicators,
          entryConditions: definition.entryConditions,
          exitConditions: definition.exitConditions,
          stopLossRules: definition.stopLossRules,
          takeProfitRules: definition.takeProfitRules,
          riskLevel: definition.riskLevel,
          defaultConfig: definition.defaultConfig as object,
          enabled: true,
        },
      });
    }

    const plan = planFor(user.subscription?.tier);
    const activations = await prisma.strategyActivation.findMany({ where: { userId: user.id } });
    if (!activations.some((a) => a.strategyId === body.strategyId) && activations.length >= plan.maxActivations) {
      return ok(
        { error: `Your ${plan.name} plan allows ${plan.maxActivations} active strateg${plan.maxActivations === 1 ? "y" : "ies"}. Upgrade your subscription for more.`, upgradeRequired: true },
        { status: 402 }
      );
    }

    const settings = await ensureRiskSettings(user.id);
    if (body.mode === "LIVE" && !plan.fullAuto && !plan.semiAuto && body.setActive) {
      return ok({ error: "Live trading mode requires at least a Basic subscription", upgradeRequired: true }, { status: 402 });
    }

    const mode = body.mode === "LIVE" && settings.emergencyStop ? "ANALYSIS_ONLY" : body.mode;
    const activation = await prisma.strategyActivation.upsert({
      where: { userId_strategyId: { userId: user.id, strategyId: body.strategyId } },
      create: {
        userId: user.id,
        strategyId: body.strategyId,
        mode,
        instruments: body.instruments,
        timeframe: body.timeframe,
        config: { ...definition.defaultConfig, ...body.config } as object,
        active: body.setActive,
      },
      update: {
        mode,
        instruments: body.instruments,
        timeframe: body.timeframe,
        config: { ...definition.defaultConfig, ...body.config } as object,
        active: body.setActive,
      },
    });
    if (body.setActive) {
      await prisma.strategyActivation.updateMany({
        where: { userId: user.id, id: { not: activation.id } },
        data: { active: false },
      });
    }
    await audit({
      userId: user.id,
      category: "STRATEGY",
      action: "strategy_activated",
      detail: { strategyId: body.strategyId, mode, instruments: body.instruments, timeframe: body.timeframe, active: body.setActive },
    });
    return ok({ activation });
  });
}
