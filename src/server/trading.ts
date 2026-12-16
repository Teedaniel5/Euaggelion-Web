import { prisma } from "./db";
import { evaluateRisk, ensureRiskSettings, positionSizeFromRisk } from "./risk";
import { executeOrder, closePosition } from "./execution";
import { notify } from "./notify";
import { audit } from "./audit";
import { getPrimaryAccount } from "./accounts";
import type { TradeDirection } from "../../generated/prisma";

export type ProposeInput = {
  userId: string;
  instrument: string;
  direction: TradeDirection;
  stopLoss: number | null;
  takeProfit: number | null;
  confidence?: number | null;
  rationale: string;
  strategyId?: string | null;
  activationId?: string | null;
  lotSize?: number | null;
  source?: "AI" | "MANUAL";
};

export async function proposeTrade(input: ProposeInput) {
  const account = await getPrimaryAccount(input.userId);
  const settings = await ensureRiskSettings(input.userId);

  let lotSize = input.lotSize ?? null;
  let riskAmount = 0;
  if (account && account.equity > 0) {
    const computed = positionSizeFromRisk(
      account.equity,
      settings.riskPercentPerTrade,
      input.stopLoss ? input.stopLoss : null,
      input.stopLoss,
      settings.maxLotSize
    );
    lotSize = lotSize ?? computed;
    riskAmount = Math.abs((input.stopLoss ?? 0) && lotSize ? 0 : 0) || estimateRisk(account.equity, settings.riskPercentPerTrade);
  }

  const decision = await evaluateRisk(input.userId, {
    instrument: input.instrument,
    direction: input.direction,
    lotSize: lotSize ?? 0,
    stopLoss: input.stopLoss,
    takeProfit: input.takeProfit,
    entryPrice: null,
    riskAmount,
    source: input.source ?? "AI",
    strategyId: input.strategyId ?? null,
  });

  const proposal = await prisma.tradeProposal.create({
    data: {
      userId: input.userId,
      accountId: account?.id ?? null,
      activationId: input.activationId ?? null,
      instrument: input.instrument,
      direction: input.direction,
      lotSize: lotSize ?? 0,
      stopLoss: input.stopLoss,
      takeProfit: input.takeProfit,
      confidence: input.confidence ?? null,
      rationale: input.rationale,
      riskCheck: decision.checks as object,
      status: decision.approved ? "PENDING" : "REJECTED",
      rejectionReason: decision.approved ? null : decision.violations.join(" "),
    },
  });

  await audit({
    userId: input.userId,
    category: "TRADE_PROPOSAL",
    action: decision.approved ? "proposal_created" : "proposal_rejected_by_risk",
    detail: { proposalId: proposal.id, instrument: input.instrument, direction: input.direction, violations: decision.violations },
  });

  if (decision.approved) {
    await notify(
      input.userId,
      "OPPORTUNITY",
      `${input.direction} opportunity on ${input.instrument}`,
      `${input.rationale.slice(0, 220)}`
    );
  }

  return { proposal, decision };
}

function estimateRisk(equity: number, riskPercent: number) {
  return equity * (riskPercent / 100);
}

export async function approveAndExecute(proposalId: string, userId: string) {
  const proposal = await prisma.tradeProposal.findFirst({ where: { id: proposalId, userId } });
  if (!proposal) throw new Error("Trade proposal not found");
  if (proposal.status !== "PENDING") throw new Error(`Proposal is ${proposal.status.toLowerCase()} and cannot be executed`);

  const settings = await ensureRiskSettings(userId);
  if (settings.emergencyStop || settings.tradingPaused) {
    throw new Error("Trading is halted (emergency stop or pause active). Trade was not executed.");
  }

  await audit({
    userId,
    category: "TRADE_APPROVAL",
    action: "proposal_approved",
    detail: { proposalId },
  });

  if (!proposal.accountId) {
    await prisma.tradeProposal.update({
      where: { id: proposalId },
      data: { status: "EXECUTION_FAILED", rejectionReason: "No connected trading account" },
    });
    throw new Error("No connected trading account. Connect a Deriv MT5 account first.");
  }

  const activation = proposal.activationId
    ? await prisma.strategyActivation.findUnique({ where: { id: proposal.activationId } })
    : null;

  if (activation && activation.mode === "ANALYSIS_ONLY") {
    await prisma.tradeProposal.update({
      where: { id: proposalId },
      data: { status: "EXECUTION_FAILED", rejectionReason: "Strategy is in analysis-only mode" },
    });
    throw new Error("The active strategy is in ANALYSIS-ONLY mode. Switch its mode to demo or live to execute trades.");
  }

  await prisma.tradeProposal.update({ where: { id: proposalId }, data: { status: "APPROVED", decidedAt: new Date() } });

  const result = await executeOrder({
    userId,
    accountId: proposal.accountId,
    instrument: proposal.instrument,
    direction: proposal.direction,
    lotSize: proposal.lotSize,
    stopLoss: proposal.stopLoss,
    takeProfit: proposal.takeProfit,
    proposalId: proposal.id,
  });

  if (!result.executed) {
    await prisma.tradeProposal.update({
      where: { id: proposalId },
      data: { status: "EXECUTION_FAILED", rejectionReason: result.message, executedAt: new Date() },
    });
    return { executed: false, message: result.message, trade: null };
  }

  const trade = await prisma.trade.create({
    data: {
      userId,
      accountId: proposal.accountId,
      activationId: proposal.activationId,
      proposalId: proposal.id,
      brokerTicket: result.ticket ?? null,
      instrument: proposal.instrument,
      direction: proposal.direction,
      lotSize: proposal.lotSize,
      entryPrice: result.filledPrice ?? 0,
      currentPrice: result.filledPrice ?? 0,
      stopLoss: proposal.stopLoss,
      takeProfit: proposal.takeProfit,
      status: "OPEN",
      source: "AI",
      strategyId: activation?.strategyId ?? null,
      executionNote: `Filled via ${result.provider}. ${result.message}`,
    },
  });

  await prisma.tradeProposal.update({
    where: { id: proposalId },
    data: { status: "EXECUTED", executedAt: new Date() },
  });

  await notify(
    userId,
    "TRADE_OPENED",
    `Trade opened: ${proposal.direction} ${proposal.instrument}`,
    `Ticket ${result.ticket || "n/a"} at ${result.filledPrice ?? "market"}`
  );
  await audit({
    userId,
    category: "BROKER_RESPONSE",
    action: "order_filled",
    detail: { tradeId: trade.id, ticket: result.ticket, price: result.filledPrice },
  });

  return { executed: true, message: result.message, trade };
}

export async function closeAiTrades(userId: string, tradeIds?: string[]) {
  const where = tradeIds?.length
    ? { id: { in: tradeIds }, userId, status: "OPEN" as const }
    : { userId, status: "OPEN" as const };
  const trades = await prisma.trade.findMany({ where });
  const results: { tradeId: string; closed: boolean; message: string }[] = [];
  for (const t of trades) {
    if (!t.brokerTicket) {
      const message = "Trade has no broker ticket; it cannot be closed through the broker bridge. The local position remains OPEN.";
      await prisma.trade.update({
        where: { id: t.id },
        data: { executionNote: message },
      });
      results.push({ tradeId: t.id, closed: false, message });
      continue;
    }
    const res = await closePosition(userId, t.brokerTicket, t.accountId ?? undefined);
    if (!res.closed) {
      // Keep the local position OPEN until the broker confirms the close.
      await prisma.trade.update({
        where: { id: t.id },
        data: { executionNote: `Close not confirmed: ${res.message}` },
      });
      results.push({ tradeId: t.id, closed: false, message: res.message });
      continue;
    }
    await prisma.trade.update({
      where: { id: t.id },
      data: {
        status: "CLOSED",
        closedAt: new Date(),
        closedPnl: t.floatingPnl,
        executionNote: res.message,
      },
    });
    await notify(userId, "TRADE_CLOSED", `Trade closed: ${t.instrument}`, res.message);
    results.push({ tradeId: t.id, closed: true, message: res.message });
  }
  return results;
}

export async function tradingOverview(userId: string) {
  const [accounts, openTrades, closedAgg, openCount, pendingProposals] = await Promise.all([
    prisma.tradingAccount.findMany({ where: { userId }, orderBy: { createdAt: "desc" } }),
    prisma.trade.findMany({ where: { userId, status: "OPEN" }, orderBy: { openedAt: "desc" } }),
    prisma.trade.aggregate({ where: { userId, status: "CLOSED" }, _sum: { closedPnl: true }, _count: true }),
    prisma.trade.count({ where: { userId, status: "OPEN" } }),
    prisma.tradeProposal.findMany({ where: { userId, status: "PENDING" }, orderBy: { createdAt: "desc" } }),
  ]);

  const closedTrades = await prisma.trade.findMany({
    where: { userId, status: "CLOSED" },
    orderBy: { closedAt: "desc" },
    take: 200,
  });
  const wins = closedTrades.filter((t) => (t.closedPnl ?? 0) > 0).length;
  const losses = closedTrades.filter((t) => (t.closedPnl ?? 0) <= 0).length;

  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const startOfWeek = new Date(startOfDay);
  startOfWeek.setDate(startOfWeek.getDate() - ((startOfWeek.getDay() + 6) % 7));
  const startOfMonth = new Date(startOfDay.getFullYear(), startOfDay.getMonth(), 1);

  const pnlSince = async (d: Date) => {
    const agg = await prisma.trade.aggregate({
      where: { userId, status: "CLOSED", closedAt: { gte: d } },
      _sum: { closedPnl: true },
    });
    return agg._sum.closedPnl ?? 0;
  };

  const [dailyPnl, weeklyPnl, monthlyPnl] = await Promise.all([
    pnlSince(startOfDay), pnlSince(startOfWeek), pnlSince(startOfMonth),
  ]);

  const primary = accounts.find((a) => a.status === "CONNECTED") ?? accounts[0] ?? null;

  return {
    accounts,
    primary,
    openTrades,
    pendingProposals,
    stats: {
      openTrades: openCount,
      closedTrades: closedAgg._count,
      wins,
      losses,
      winRate: wins + losses > 0 ? (wins / (wins + losses)) * 100 : 0,
      netPnl: closedAgg._sum.closedPnl ?? 0,
      dailyPnl,
      weeklyPnl,
      monthlyPnl,
    },
  };
}
