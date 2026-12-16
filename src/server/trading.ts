import { prisma } from "./db";
import { evaluateRisk, ensureRiskSettings } from "./risk";
import { executeOrder, closePosition } from "./execution";
import { notify } from "./notify";
import { audit } from "./audit";
import { getPrimaryAccount } from "./accounts";
import { decryptSecret } from "./crypto";
import {
  getSymbolSpecification,
  getSymbolCurrentPrice,
  resolveMt5Symbol,
  type SymbolSpec,
} from "./mt5Bridge";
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

  // Size positions from the broker's own symbol specification (tick value,
  // tick size, volume step). When real specs cannot be retrieved we fail
  // closed: no invented lot sizes, no invented monetary risk.
  let lotSize = input.lotSize ?? 0;
  let riskAmount = Number.MAX_SAFE_INTEGER;
  let entryPrice: number | null = null;
  const sizingNotes: string[] = [];

  const bridgeAccountId = account?.provider === "metaapi_mt5" ? account.bridgeAccountId : null;
  const bridgeRegion = account?.provider === "metaapi_mt5" ? account.bridgeRegion : null;
  const credentialCipher = account?.provider === "metaapi_mt5" ? account.credentialCipher : null;
  const mt5Ready =
    account?.provider === "metaapi_mt5" &&
    account.status === "CONNECTED" &&
    Boolean(credentialCipher && bridgeAccountId && bridgeRegion);

  if (mt5Ready && account && bridgeAccountId && bridgeRegion && credentialCipher) {
    try {
      const token = decryptSecret({
        cipher: account.credentialCipher,
        iv: account.credentialIv,
        tag: account.credentialTag,
      });
      const mt5Symbol = await resolveMt5Symbol(token, bridgeAccountId, bridgeRegion, input.instrument);
      if (!mt5Symbol) {
        sizingNotes.push(`Instrument ${input.instrument} was not found on the connected MT5 account; connect a matching Deriv MT5 account or choose a supported instrument.`);
      } else {
        const spec: SymbolSpec | null = await getSymbolSpecification(token, bridgeAccountId, bridgeRegion, mt5Symbol);
        const price = await getSymbolCurrentPrice(token, bridgeAccountId, bridgeRegion, mt5Symbol);
        const mid = price ? (price.bid + price.ask) / 2 : NaN;
        const slDistance =
          input.stopLoss && Number.isFinite(mid) ? Math.abs(mid - input.stopLoss) : null;
        if (!spec || !(spec.tickSize > 0) || !(spec.tickValue > 0) || !slDistance) {
          sizingNotes.push(
            !spec
              ? `Broker specification for ${mt5Symbol} is unavailable; refusing to guess lot size.`
              : !input.stopLoss
                ? "A stop-loss price is required to size this trade from real broker data."
                : `Live price for ${mt5Symbol} is unavailable; refusing to guess lot size.`
          );
        } else {
          entryPrice = Number(mid.toFixed(spec.tickSize < 0.01 ? 5 : 2));
          const riskPerLot = (slDistance / spec.tickSize) * spec.tickValue;
          if (!input.lotSize) {
            const riskBudget = account.equity * (settings.riskPercentPerTrade / 100);
            const step = spec.volumeStep > 0 ? spec.volumeStep : 0.01;
            let lots = Math.floor(riskBudget / riskPerLot / step) * step;
            lots = Math.min(lots, settings.maxLotSize, spec.maxVolume > 0 ? spec.maxVolume : settings.maxLotSize);
            lots = Math.round(lots / step) * step;
            lotSize = Number(lots.toFixed(2));
            if (lotSize < spec.minVolume) {
              sizingNotes.push(`Computed size ${lotSize} is below the broker minimum ${spec.minVolume} lots for ${mt5Symbol}; the risk check below fails closed instead of oversizing.`);
            }
          }
          riskAmount = Number((lotSize * riskPerLot).toFixed(2));
        }
      }
    } catch (err) {
      sizingNotes.push(`Broker data lookup failed: ${err instanceof Error ? err.message : "unknown error"}. Refusing to guess lot size.`);
    }
  } else if (!mt5Ready) {
    sizingNotes.push("No connected MT5 execution account is available; AI proposals stay blocked until an MT5 login is connected on the Accounts page.");
  }

  const decision = await evaluateRisk(input.userId, {
    instrument: input.instrument,
    direction: input.direction,
    lotSize: lotSize ?? 0,
    stopLoss: input.stopLoss,
    takeProfit: input.takeProfit,
    entryPrice,
    riskAmount,
    source: input.source ?? "AI",
    strategyId: input.strategyId ?? null,
  });
  for (const note of sizingNotes) decision.violations.push(note);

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

export type ManualTradeInput = {
  userId: string;
  instrument: string;
  direction: TradeDirection;
  lotSize: number;
  stopLoss?: number | null;
  takeProfit?: number | null;
};

export type ManualSpecPreview = {
  resolvedSymbol: string | null;
  minVolume: number;
  maxVolume: number;
  volumeStep: number;
  tickValue: number;
  tickSize: number;
  bid: number | null;
  ask: number | null;
  spread: number | null;
  note?: string;
};

export async function manualInstrumentSpec(
  userId: string,
  instrument: string
): Promise<{ ok: boolean; spec?: ManualSpecPreview; message?: string }> {
  const account = await getPrimaryAccount(userId);
  if (!account || account.provider !== "metaapi_mt5" || account.status !== "CONNECTED" ||
    !account.bridgeAccountId || !account.bridgeRegion || !account.credentialCipher) {
    return { ok: false, message: "No connected MT5 execution account. Connect your MT5 login on the Accounts page to trade manually." };
  }
  const token = decryptSecret({ cipher: account.credentialCipher, iv: account.credentialIv, tag: account.credentialTag });
  try {
    const resolved = await resolveMt5Symbol(token, account.bridgeAccountId, account.bridgeRegion, instrument);
    if (!resolved) {
      return { ok: false, message: `Instrument ${instrument} was not found on the connected MT5 account. Open your MT5 terminal to see the exact symbols this account can trade.` };
    }
    const spec = await getSymbolSpecification(token, account.bridgeAccountId, account.bridgeRegion, resolved);
    const price = await getSymbolCurrentPrice(token, account.bridgeAccountId, account.bridgeRegion, resolved);
    if (!spec) {
      return { ok: false, message: `Broker specification for ${resolved} is unavailable right now.` };
    }
    return {
      ok: true,
      spec: {
        resolvedSymbol: resolved,
        minVolume: spec.minVolume,
        maxVolume: spec.maxVolume,
        volumeStep: spec.volumeStep,
        tickValue: spec.tickValue,
        tickSize: spec.tickSize,
        bid: price?.bid ?? null,
        ask: price?.ask ?? null,
        spread: price ? Number((price.ask - price.bid).toFixed(6)) : null,
      },
    };
  } catch (err) {
    return { ok: false, message: `Broker data lookup failed: ${err instanceof Error ? err.message : "unknown error"}` };
  }
}

export async function manualTrade(input: ManualTradeInput) {
  const account = await getPrimaryAccount(input.userId);
  if (!account || account.provider !== "metaapi_mt5" || account.status !== "CONNECTED" ||
    !account.bridgeAccountId || !account.bridgeRegion || !account.credentialCipher) {
    return { executed: false, message: "No connected MT5 execution account. Connect your MT5 login on the Accounts page. This order was NOT sent to any broker.", trade: null };
  }
  if (!Number.isFinite(input.lotSize) || input.lotSize <= 0) {
    return { executed: false, message: "Lot size must be a positive number. This order was NOT sent to any broker.", trade: null };
  }

  const token = decryptSecret({ cipher: account.credentialCipher, iv: account.credentialIv, tag: account.credentialTag });
  let resolvedSymbol: string | null = null;
  let lotSize = input.lotSize;
  let entryPrice: number | null = null;
  let riskAmount = Number.MAX_SAFE_INTEGER;
  const notes: string[] = [];

  try {
    resolvedSymbol = await resolveMt5Symbol(token, account.bridgeAccountId, account.bridgeRegion, input.instrument);
    if (!resolvedSymbol) {
      return { executed: false, message: `Instrument ${input.instrument} was not found on the connected MT5 account. This order was NOT sent to any broker.`, trade: null };
    }
    const spec = await getSymbolSpecification(token, account.bridgeAccountId, account.bridgeRegion, resolvedSymbol);
    const price = await getSymbolCurrentPrice(token, account.bridgeAccountId, account.bridgeRegion, resolvedSymbol);
    const mid = price ? (price.bid + price.ask) / 2 : NaN;
    const slDistance = input.stopLoss && Number.isFinite(mid) ? Math.abs(mid - input.stopLoss) : null;
    if (!spec || !(spec.tickSize > 0) || !(spec.tickValue > 0)) {
      notes.push("Broker symbol specification is unavailable; refusing to guess monetary risk.");
    } else {
      if (!input.lotSize) {
        notes.push("A lot size is required for manual trades.");
      }
      entryPrice = Number(mid.toFixed(spec.tickSize < 0.01 ? 5 : 2));
      if (slDistance) {
        const riskPerLot = (slDistance / spec.tickSize) * spec.tickValue;
        riskAmount = Number((lotSize * riskPerLot).toFixed(2));
      }
      // Clamp volume to the broker's own real limits.
      const step = spec.volumeStep > 0 ? spec.volumeStep : 0.01;
      lotSize = Math.max(spec.minVolume, Math.min(lotSize, spec.maxVolume > 0 ? spec.maxVolume : lotSize));
      lotSize = Math.round(lotSize / step) * step;
      lotSize = Number(lotSize.toFixed(2));
      if (lotSize !== input.lotSize) {
        notes.push(`Volume adjusted to the broker's real limits: ${lotSize} lots (min ${spec.minVolume}, max ${spec.maxVolume}, step ${step}).`);
      }
    }
  } catch (err) {
    return { executed: false, message: `Broker data lookup failed: ${err instanceof Error ? err.message : "unknown error"}. This order was NOT sent to any broker.`, trade: null };
  }

  const decision = await evaluateRisk(input.userId, {
    instrument: input.instrument,
    direction: input.direction,
    lotSize,
    stopLoss: input.stopLoss ?? null,
    takeProfit: input.takeProfit ?? null,
    entryPrice,
    riskAmount,
    source: "MANUAL",
    strategyId: null,
  });
  for (const note of notes) decision.violations.push(note);

  if (!decision.approved) {
    await audit({
      userId: input.userId,
      category: "TRADE_PROPOSAL",
      action: "manual_trade_rejected_by_risk",
      detail: { instrument: input.instrument, direction: input.direction, lotSize, violations: decision.violations },
    });
    return { executed: false, message: `The risk engine rejected this manual trade. ${decision.violations.join(" ")}`, trade: null, decision };
  }

  const result = await executeOrder({
    userId: input.userId,
    accountId: account.id,
    instrument: input.instrument,
    direction: input.direction,
    lotSize,
    stopLoss: input.stopLoss ?? null,
    takeProfit: input.takeProfit ?? null,
  });
  if (!result.executed) {
    return { executed: false, message: result.message, trade: null };
  }

  const trade = await prisma.trade.create({
    data: {
      userId: input.userId,
      accountId: account.id,
      proposalId: null,
      brokerTicket: result.ticket ?? null,
      instrument: input.instrument,
      direction: input.direction,
      lotSize,
      entryPrice: result.filledPrice ?? entryPrice ?? 0,
      currentPrice: result.filledPrice ?? entryPrice ?? 0,
      stopLoss: input.stopLoss ?? null,
      takeProfit: input.takeProfit ?? null,
      status: "OPEN",
      source: "MANUAL",
      executionNote: `Manual order filled via ${result.provider}. ${result.message}`,
    },
  });
  await notify(input.userId, "TRADE_OPENED", `Manual trade opened: ${input.direction} ${input.instrument}`, `Ticket ${result.ticket || "n/a"} at ${result.filledPrice ?? "market"}`);
  return { executed: true, message: result.message, trade, specNote: notes.join(" ") };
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
