import { prisma } from "../db";
import { STRATEGY_MAP } from "../strategies/definitions";
import { MQL5_CODE } from "../strategies/mql5";
import { evaluateStrategy } from "../strategies/engine";
import { fetchCandles, symbolLabel } from "../marketData";
import { ensureRiskSettings, evaluateRisk } from "../risk";
import { proposeTrade, approveAndExecute, closeAiTrades, tradingOverview } from "../trading";
import { getPrimaryAccount, syncAllAccounts } from "../accounts";
import { notify } from "../notify";
import { audit } from "../audit";
import { env } from "../env";
import type { TradeDirection } from "../../../generated/prisma";

export type ToolContext = { userId: string; email: string };

export type ToolResult = { ok: boolean; data: unknown; spoken: string };

function num(v: unknown, fallback: number) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

async function getActivation(userId: string) {
  return prisma.strategyActivation.findFirst({
    where: { userId, active: true },
    orderBy: { updatedAt: "desc" },
    include: { strategy: true },
  });
}

export async function analyzeMarket(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolResult> {
  const activation = await getActivation(ctx.userId);
  if (!activation) {
    return { ok: false, data: null, spoken: "You have no active strategy. Activate a strategy in the Strategy Marketplace first, then ask me to analyse the market." };
  }
  const strategy = STRATEGY_MAP.get(activation.strategyId);
  if (!strategy) return { ok: false, data: null, spoken: "The active strategy definition could not be found." };

  const instrument = (args.instrument as string) || activation.instruments[0];
  const timeframe = (args.timeframe as string) || activation.timeframe;
  const snapshot = await fetchCandles(instrument, timeframe, 200);
  if (snapshot.source === "unavailable") {
    return { ok: false, data: snapshot, spoken: `I could not retrieve live market data for ${instrument}: ${snapshot.error}. I will not guess prices.` };
  }
  const signal = evaluateStrategy(strategy, snapshot.candles, activation.config as Record<string, unknown>);
  const spot = snapshot.spot;
  const spoken =
    signal.direction === "NONE"
      ? `I analysed ${symbolLabel(instrument)} on ${timeframe} using the ${strategy.name}. No entry conditions are satisfied right now. ${signal.rationale.slice(-2).join(" ")}`
      : `I analysed ${symbolLabel(instrument)} on ${timeframe} using the ${strategy.name}. ${signal.direction} setup detected at ${signal.entryPrice} (spot ${spot}). ${signal.rationale.join(" ")}`;
  return { ok: true, data: { instrument, timeframe, strategy: strategy.name, signal, spot, source: snapshot.source }, spoken };
}

export async function findOpportunity(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolResult> {
  const activation = await getActivation(ctx.userId);
  if (!activation) {
    return { ok: false, data: null, spoken: "No active strategy. Activate one in the Strategy Marketplace and I will scan with its rules." };
  }
  const strategy = STRATEGY_MAP.get(activation.strategyId);
  if (!strategy) return { ok: false, data: null, spoken: "Active strategy definition missing." };
  const instruments = args.instruments instanceof Array && args.instruments.length
    ? (args.instruments as string[])
    : activation.instruments.slice(0, 4);
  const timeframe = (args.timeframe as string) || activation.timeframe;
  const results: any[] = [];
  for (const instrument of instruments) {
    const snapshot = await fetchCandles(instrument, timeframe, 200);
    if (snapshot.source === "unavailable") {
      results.push({ instrument, error: snapshot.error });
      continue;
    }
    const signal = evaluateStrategy(strategy, snapshot.candles, activation.config as Record<string, unknown>);
    results.push({ instrument, spot: snapshot.spot, direction: signal.direction, confidence: signal.confidence, entryPrice: signal.entryPrice, stopLoss: signal.stopLoss, takeProfit: signal.takeProfit, rationale: signal.rationale });
  }
  const hits = results.filter((r) => r.direction && r.direction !== "NONE");
  const spoken = hits.length
    ? `${hits.length} opportunity(ies) found with ${strategy.name}: ` +
      hits.map((h) => `${h.direction} ${h.instrument} at ${h.entryPrice} (confidence ${Math.round(h.confidence)}%)`).join("; ") +
      ". Ask me to propose the trade if you want it prepared for execution."
    : `I scanned ${instruments.join(", ")} on ${timeframe} with ${strategy.name}. No strategy entry conditions are satisfied at the moment.`;
  return { ok: true, data: results, spoken };
}

export async function proposeFromSignal(
  ctx: ToolContext,
  args: Record<string, unknown>
): Promise<ToolResult> {
  const activation = await getActivation(ctx.userId);
  if (!activation) return { ok: false, data: null, spoken: "No active strategy - cannot propose a trade." };
  const instrument = (args.instrument as string) || activation.instruments[0];
  const direction = String(args.direction || "").toUpperCase() as TradeDirection;
  if (direction !== "BUY" && direction !== "SELL") {
    return { ok: false, data: null, spoken: "I need a direction (BUY or SELL) to propose a trade." };
  }
  const snapshot = await fetchCandles(instrument, activation.timeframe, 200);
  if (snapshot.source === "unavailable") {
    return { ok: false, data: null, spoken: `No live market data for ${instrument}, so I will not fabricate an entry price.` };
  }
  const signal = evaluateStrategy(STRATEGY_MAP.get(activation.strategyId)!, snapshot.candles, activation.config as Record<string, unknown>);
  const stopLoss = args.stopLoss !== undefined && args.stopLoss !== null ? num(args.stopLoss, 0) || null : signal.stopLoss;
  const takeProfit = args.takeProfit !== undefined && args.takeProfit !== null ? num(args.takeProfit, 0) || null : signal.takeProfit;
  if (!stopLoss) {
    return { ok: false, data: null, spoken: "This setup has no valid stop-loss level, and your risk rules require one. Trade not proposed." };
  }
  const { proposal, decision } = await proposeTrade({
    userId: ctx.userId,
    instrument,
    direction,
    stopLoss,
    takeProfit,
    confidence: signal.confidence,
    rationale: signal.rationale.join(" ") || `Strategy signal from ${activation.strategy.name}`,
    strategyId: activation.strategyId,
    activationId: activation.id,
  });
  const spoken = decision.approved
    ? `I prepared a ${direction} proposal on ${instrument}: lot ${proposal.lotSize}, SL ${proposal.stopLoss}, TP ${proposal.takeProfit}. It passed all risk checks and is awaiting ${decision.settings.operatingMode === "FULLY_AUTOMATIC" ? "automatic execution" : "your approval"}.`
    : `The risk engine rejected this trade. Reason: ${decision.violations.join(" ")}`;
  return { ok: decision.approved, data: { proposal, decision }, spoken };
}

export async function executeApproved(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolResult> {
  const settings = await ensureRiskSettings(ctx.userId);
  const proposalId = args.proposalId as string | undefined;
  let target = proposalId;
  if (!target) {
    const pending = await prisma.tradeProposal.findFirst({
      where: { userId: ctx.userId, status: "PENDING" },
      orderBy: { createdAt: "desc" },
    });
    target = pending?.id;
  }
  if (!target) return { ok: false, data: null, spoken: "There is no pending trade proposal to execute." };

  const settings2 = await ensureRiskSettings(ctx.userId);
  const mode = settings2.operatingMode;
  const account = await getPrimaryAccount(ctx.userId);
  const activation = proposalId
    ? await prisma.tradeProposal.findUnique({ where: { id: proposalId } }).then((p) => p?.activationId)
    : null;

  if (mode === "ANALYSIS") {
    return { ok: false, data: { mode }, spoken: "You are in ANALYSIS mode. I can analyse and propose, but execution is locked. Switch operating mode in the Risk Control Centre." };
  }
  if (mode === "SEMI_AUTOMATIC") {
    return { ok: false, data: { mode, proposalId: target }, spoken: "You are in SEMI-AUTOMATIC mode. This proposal is waiting for your explicit approval in the dashboard before it can be executed." };
  }
  if (mode === "FULLY_AUTOMATIC") {
    try {
      const result = await approveAndExecute(target, ctx.userId);
      if (result.executed) {
        return { ok: true, data: result, spoken: `Executed. ${result.message} The trade is now visible in your Trade Monitor and dashboard.` };
      }
      return { ok: false, data: result, spoken: `Execution did not complete: ${result.message}` };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Execution failed";
      return { ok: false, data: null, spoken: `Execution failed: ${message}` };
    }
  }
  return { ok: false, data: null, spoken: "Unknown operating mode." };
}

export async function accountSummary(ctx: ToolContext): Promise<ToolResult> {
  const account = await getPrimaryAccount(ctx.userId);
  if (!account) {
    return { ok: false, data: null, spoken: "No trading account is connected yet. Connect your Deriv MT5 account in the Accounts section - I never quote balances I cannot verify." };
  }
  await syncAllAccounts(ctx.userId).catch(() => null);
  const fresh = await prisma.tradingAccount.findUnique({ where: { id: account.id } });
  const spoken = `Account ${fresh!.login} (${fresh!.kind}, ${fresh!.status}): balance ${fresh!.balance.toFixed(2)} ${fresh!.currency}, equity ${fresh!.equity.toFixed(2)} ${fresh!.currency}, free margin ${fresh!.freeMargin.toFixed(2)} ${fresh!.currency}, floating P/L ${fresh!.floatingPnl.toFixed(2)} ${fresh!.currency}. Last sync ${fresh!.lastSyncAt?.toISOString() ?? "never"}.`;
  return { ok: true, data: fresh, spoken };
}

export async function openPositions(ctx: ToolContext): Promise<ToolResult> {
  const trades = await prisma.trade.findMany({ where: { userId: ctx.userId, status: "OPEN" }, orderBy: { openedAt: "desc" } });
  if (trades.length === 0) return { ok: true, data: [], spoken: "You have no open positions recorded by the platform." };
  const spoken = `You have ${trades.length} open position(s): ` + trades.map((t) => `${t.direction} ${t.instrument} lot ${t.lotSize} entry ${t.entryPrice}${t.brokerTicket ? `, ticket ${t.brokerTicket}` : ""}`).join("; ") + ".";
  return { ok: true, data: trades, spoken };
}

export async function closePositions(ctx: ToolContext): Promise<ToolResult> {
  const results = await closeAiTrades(ctx.userId);
  if (results.length === 0) return { ok: true, data: [], spoken: "No open positions to close." };
  const spoken = results.map((r) => (r.closed ? `Closed trade ${r.tradeId}.` : `Could not route close for trade ${r.tradeId}: ${r.message}`)).join(" ");
  return { ok: true, data: results, spoken };
}

export async function setRiskLimits(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolResult> {
  const patch: Record<string, unknown> = {};
  const allowed = [
    "riskPercentPerTrade", "maxDailyLossPercent", "maxTradesPerDay", "maxSimultaneousPositions",
    "maxLotSize", "requireStopLoss", "requireTakeProfit", "maxDrawdownPercent",
    "sessionStartHour", "sessionEndHour",
  ];
  for (const key of allowed) {
    if (args[key] !== undefined) patch[key] = num(args[key], 0);
  }
  if (Object.keys(patch).length === 0) {
    const current = await ensureRiskSettings(ctx.userId);
    return { ok: true, data: current, spoken: "No risk parameters were specified. Your current limits are unchanged." };
  }
  const updated = await prisma.riskSettings.update({ where: { userId: ctx.userId }, data: patch });
  await audit({ userId: ctx.userId, category: "RISK", action: "risk_settings_updated_by_ai", detail: patch });
  const spoken = `Risk limits updated: ${Object.entries(patch).map(([k, v]) => `${k} = ${v}`).join(", ")}. These limits are enforced on every trade - I cannot override them.`;
  return { ok: true, data: updated, spoken };
}

export async function setTradingPause(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolResult> {
  const paused = Boolean(args.paused);
  await prisma.riskSettings.update({ where: { userId: ctx.userId }, data: { tradingPaused: paused } });
  await audit({ userId: ctx.userId, category: "RISK", action: paused ? "ai_trading_paused" : "ai_trading_resumed", detail: {} });
  if (paused) await notify(ctx.userId, "AI_PAUSED", "AI trading paused", "New AI trade openings are halted until you resume.");
  return { ok: true, data: { paused }, spoken: paused ? "AI trading paused. I will not open new trades until you resume it." : "AI trading resumed, subject to your risk limits." };
}

export async function performanceSummary(ctx: ToolContext): Promise<ToolResult> {
  const overview = await tradingOverview(ctx.userId);
  const s = overview.stats;
  const spoken = `Performance summary: ${s.closedTrades} closed trade(s), ${s.wins} wins / ${s.losses} losses, win rate ${s.winRate.toFixed(1)}%, net P/L $${s.netPnl.toFixed(2)}. Today $${s.dailyPnl.toFixed(2)}, this week $${s.weeklyPnl.toFixed(2)}, this month $${s.monthlyPnl.toFixed(2)}. ${s.openTrades} position(s) still open.`;
  return { ok: true, data: overview.stats, spoken };
}

export async function switchStrategy(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolResult> {
  const strategyId = String(args.strategyId ?? "");
  const definition = STRATEGY_MAP.get(strategyId);
  if (!definition) return { ok: false, data: null, spoken: `I could not find a strategy called "${strategyId}". Available: ${[...STRATEGY_MAP.values()].map((s) => s.name).join(", ")}.` };
  const dbStrategy = await prisma.strategy.findUnique({ where: { id: strategyId } });
  if (dbStrategy && !dbStrategy.enabled) {
    return { ok: false, data: null, spoken: `${definition.name} is currently disabled by the platform administrators.` };
  }
  const existing = await prisma.strategyActivation.findUnique({
    where: { userId_strategyId: { userId: ctx.userId, strategyId } },
  });
  if (existing) {
    await prisma.strategyActivation.update({ where: { id: existing.id }, data: { active: true, updatedAt: new Date() } });
    await prisma.strategyActivation.updateMany({ where: { userId: ctx.userId, id: { not: existing.id } }, data: { active: false } });
  } else {
    return { ok: false, data: null, spoken: `${definition.name} has not been activated yet. Activate it in the Strategy Marketplace (with its mode and parameters) and then I can switch to it.` };
  }
  await audit({ userId: ctx.userId, category: "STRATEGY", action: "strategy_switched_by_ai", detail: { strategyId } });
  return { ok: true, data: definition, spoken: `Switched to ${definition.name}. I have loaded its rules: ${definition.methodology} Its entry conditions are now my active trading context.` };
}

export async function aiStatus(ctx: ToolContext): Promise<ToolResult> {
  const [activation, settings, account] = await Promise.all([
    getActivation(ctx.userId),
    ensureRiskSettings(ctx.userId),
    getPrimaryAccount(ctx.userId),
  ]);
  const spoken = `Current context - strategy: ${activation?.strategy.name ?? "none selected"}; instrument: ${activation?.instruments[0] ?? "n/a"}; timeframe: ${activation?.timeframe ?? "n/a"}; operating mode: ${settings.operatingMode}; risk per trade: ${settings.riskPercentPerTrade}%; trading ${settings.tradingPaused ? "paused" : "active"}${settings.emergencyStop ? " (EMERGENCY STOP ACTIVE)" : ""}; account: ${account ? `${account.login} (${account.kind})` : "not connected"}; execution bridge: ${env.mt5BridgeProvider === "metaapi" && env.metaapiToken ? "configured" : "not configured (proposals only)"}.`;
  return { ok: true, data: { activation, settings, account }, spoken };
}

export async function strategyCode(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolResult> {
  const strategyId = String(args.strategyId ?? "");
  const definition = STRATEGY_MAP.get(strategyId);
  if (!definition) {
    return { ok: false, data: null, spoken: `I could not find a strategy called "${strategyId}". Available: ${[...STRATEGY_MAP.values()].map((s) => s.name).join(", ")}.` };
  }
  const code = MQL5_CODE[strategyId];
  if (!code) return { ok: false, data: null, spoken: `No MQL5 reference source is published for ${definition.name} yet.` };
  const spoken = `${definition.name} - MQL5 reference source. Methodology: ${definition.methodology} Entry rules: ${definition.entryConditions.join("; ")}. Exits: ${definition.exitConditions.join("; ")}. Stops: ${definition.stopLossRules.join("; ")}. Targets: ${definition.takeProfitRules.join("; ")}. The full MQL5 Expert Advisor source is in the data field and on the Strategy Marketplace page - walk the user through whichever part they ask about.`;
  return { ok: true, data: { strategyId, name: definition.name, methodology: definition.methodology, mql5: code }, spoken };
}
