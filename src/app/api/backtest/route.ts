import { z } from "zod";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { handle, ok } from "@/server/api";
import { runBacktest } from "@/server/backtest";
import { planFor } from "@/server/plans";

export async function GET() {
  return handle(async () => {
    const user = await requireUser();
    const runs = await prisma.backtestRun.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 20,
    });
    return ok({ runs, backtestingEnabled: planFor(user.subscription?.tier).backtesting });
  });
}

const schema = z.object({
  strategyId: z.string(),
  instrument: z.string(),
  timeframe: z.string(),
  dateFrom: z.string(),
  dateTo: z.string(),
  riskPercent: z.number().min(0.1).max(10).default(1),
});

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireUser();
    const plan = planFor(user.subscription?.tier);
    if (!plan.backtesting) {
      return ok({ error: "The Backtesting Centre requires a Basic plan or higher", upgradeRequired: true }, { status: 402 });
    }
    const body = schema.parse(await req.json());
    const result = await runBacktest({
      userId: user.id,
      strategyId: body.strategyId,
      instrument: body.instrument,
      timeframe: body.timeframe,
      dateFrom: new Date(body.dateFrom),
      dateTo: new Date(body.dateTo),
      riskPercent: body.riskPercent,
    });
    return ok({ result });
  });
}
