import { z } from "zod";
import { prisma } from "@/server/db";
import { requireAdmin } from "@/server/auth";
import { handle, ok } from "@/server/api";
import { STRATEGIES } from "@/server/strategies/definitions";
import { audit } from "@/server/audit";export async function GET() {
  return handle(async () => {
    await requireAdmin();
    const dbStrategies = await prisma.strategy.findMany();
    const enabledMap = new Map(dbStrategies.map((s) => [s.id, s.enabled]));
    return ok({
      strategies: STRATEGIES.map((s) => ({
        id: s.id,
        name: s.name,
        riskLevel: s.riskLevel,
        enabled: enabledMap.get(s.id) ?? true,
      })),
    });
  });
}

const schema = z.object({ strategyId: z.string(), enabled: z.boolean() });

export async function POST(req: Request) {
  return handle(async () => {
    const admin = await requireAdmin();
    const { strategyId, enabled } = schema.parse(await req.json());
    const definition = STRATEGIES.find((s) => s.id === strategyId);
    await prisma.strategy.upsert({
      where: { id: strategyId },
      create: {
        id: strategyId,
        name: definition?.name ?? strategyId,
        tagline: definition?.tagline ?? "",
        description: definition?.description ?? "",
        methodology: definition?.methodology ?? "",
        riskLevel: definition?.riskLevel ?? "MEDIUM",
        defaultConfig: (definition?.defaultConfig ?? {}) as object,
        enabled,
      },
      update: { enabled },
    });
    await audit({ userId: admin.id, category: "ADMIN", action: enabled ? "strategy_enabled" : "strategy_disabled", detail: { strategyId } });
    return ok({ ok: true });
  });
}
