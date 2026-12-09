import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { handle, ok } from "@/server/api";
import { tradingOverview, closeAiTrades } from "@/server/trading";
import { executionBridgeLabel, executionBridgeConfigured } from "@/server/execution";
import { z } from "zod";

export async function GET() {
  return handle(async () => {
    const user = await requireUser();
    const [overview, history] = await Promise.all([
      tradingOverview(user.id),
      prisma.trade.findMany({
        where: { userId: user.id, status: "CLOSED" },
        orderBy: { closedAt: "desc" },
        take: 100,
      }),
    ]);
    return ok({
      ...overview,
      history,
      executionBridge: { configured: executionBridgeConfigured(), label: executionBridgeLabel() },
    });
  });
}

const closeSchema = z.object({ tradeIds: z.array(z.string()).optional() });

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireUser();
    const { tradeIds } = closeSchema.parse(await req.json().catch(() => ({})));
    const results = await closeAiTrades(user.id, tradeIds);
    return ok({ results });
  });
}
