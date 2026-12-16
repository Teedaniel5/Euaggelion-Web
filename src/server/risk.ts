import { prisma } from "./db";
import { notify } from "./notify";
import type { RiskSettings, TradeDirection } from "../../generated/prisma";

export type TradeIntent = {
  instrument: string;
  direction: TradeDirection;
  lotSize: number;
  stopLoss: number | null;
  takeProfit: number | null;
  entryPrice: number | null;
  riskAmount: number;
  source: "AI" | "MANUAL";
  strategyId?: string | null;
};

export type RiskDecision = {
  approved: boolean;
  violations: string[];
  checks: Record<string, { passed: boolean; detail: string }>;
  settings: RiskSettings;
};

const DEFAULTS = {
  riskPercentPerTrade: 1,
  maxDailyLossPercent: 5,
  maxTradesPerDay: 10,
  maxSimultaneousPositions: 3,
  maxLotSize: 0.5,
  requireStopLoss: true,
  requireTakeProfit: true,
  maxDrawdownPercent: 20,
  sessionStartHour: 0,
  sessionEndHour: 24,
};

export async function ensureRiskSettings(userId: string) {
  const existing = await prisma.riskSettings.findUnique({ where: { userId } });
  if (existing) return existing;
  return prisma.riskSettings.create({
    data: { userId, ...DEFAULTS, operatingMode: "ANALYSIS" },
  });
}

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

export async function evaluateRisk(
  userId: string,
  intent: TradeIntent
): Promise<RiskDecision> {
  const settings = await ensureRiskSettings(userId);
  const checks: RiskDecision["checks"] = {};
  const violations: string[] = [];

  const account = await prisma.tradingAccount.findFirst({
    where: { userId, status: "CONNECTED" },
    orderBy: { createdAt: "desc" },
  });
  const equity = account?.equity ?? 0;
  const balance = account?.balance ?? 0;

  const add = (name: string, passed: boolean, detail: string) => {
    checks[name] = { passed, detail };
    if (!passed) violations.push(detail);
  };

  if (settings.emergencyStop) {
    add(
      "emergency_stop",
      false,
      "Emergency stop is active. All AI trading is halted. Deactivate the emergency stop in the Risk Control Centre to resume."
    );
  }
  if (settings.tradingPaused) {
    add("ai_paused", false, "AI trading is paused. Resume AI trading from the Risk Control Centre.");
  }

  const hour = new Date().getHours();
  const sessionOk =
    settings.sessionStartHour <= settings.sessionEndHour
      ? hour >= settings.sessionStartHour && hour < settings.sessionEndHour
      : hour >= settings.sessionStartHour || hour < settings.sessionEndHour;
  add(
    "trading_session",
    sessionOk,
    sessionOk
      ? `Current hour ${hour} is within the allowed trading window (${settings.sessionStartHour}:00 - ${settings.sessionEndHour}:00 UTC-local).`
      : `Current hour ${hour} is outside your allowed trading window (${settings.sessionStartHour}:00 - ${settings.sessionEndHour}:00 UTC-local).`
  );

  add(
    "risk_per_trade",
    intent.riskAmount <= equity * (settings.riskPercentPerTrade / 100),
    intent.riskAmount <= equity * (settings.riskPercentPerTrade / 100)
      ? `Estimated risk $${intent.riskAmount.toFixed(2)} is within ${(settings.riskPercentPerTrade).toFixed(2)}% of equity.`
      : `Estimated risk $${intent.riskAmount.toFixed(2)} exceeds your ${(settings.riskPercentPerTrade).toFixed(2)}% per-trade risk limit on equity $${equity.toFixed(2)}.`
  );

  add(
    "connected_account",
    Boolean(account && account.status === "CONNECTED" && equity > 0),
    account && account.status === "CONNECTED" && equity > 0
      ? "A connected account with positive equity is available."
      : "No verified connected trading account with positive equity is available. Trading is blocked."
  );

  add(
    "positive_lot_size",
    Number.isFinite(intent.lotSize) && intent.lotSize > 0,
    Number.isFinite(intent.lotSize) && intent.lotSize > 0
      ? `Proposed volume ${intent.lotSize} is positive.`
      : "A valid positive lot size is required. Trading is blocked."
  );

  add(
    "lot_size",
    intent.lotSize <= settings.maxLotSize,
    intent.lotSize <= settings.maxLotSize
      ? `Lot size ${intent.lotSize} is within the maximum of ${settings.maxLotSize}.`
      : `Lot size ${intent.lotSize} exceeds your maximum lot size of ${settings.maxLotSize}.`
  );

  if (settings.requireStopLoss && intent.stopLoss === null) {
    add("stop_loss_required", false, "Stop-loss is mandatory in your risk settings, and this trade has none.");
  } else {
    add("stop_loss_required", true, intent.stopLoss === null ? "Stop-loss not required by your settings." : `Stop-loss provided at ${intent.stopLoss}.`);
  }
  if (settings.requireTakeProfit && intent.takeProfit === null) {
    add("take_profit_required", false, "Take-profit is mandatory in your risk settings, and this trade has none.");
  } else {
    add("take_profit_required", true, intent.takeProfit === null ? "Take-profit not required by your settings." : `Take-profit provided at ${intent.takeProfit}.`);
  }

  const openTrades = await prisma.trade.count({ where: { userId, status: "OPEN" } });
  add(
    "max_simultaneous",
    openTrades < settings.maxSimultaneousPositions,
    openTrades < settings.maxSimultaneousPositions
      ? `${openTrades} open position(s), below your limit of ${settings.maxSimultaneousPositions}.`
      : `You already hold ${openTrades} open position(s); your limit is ${settings.maxSimultaneousPositions}.`
  );

  const tradesToday = await prisma.trade.count({
    where: { userId, openedAt: { gte: startOfToday() }, status: { in: ["OPEN", "CLOSED"] } },
  });
  add(
    "max_trades_per_day",
    tradesToday < settings.maxTradesPerDay,
    tradesToday < settings.maxTradesPerDay
      ? `${tradesToday} trade(s) today, below your limit of ${settings.maxTradesPerDay}.`
      : `Daily trade limit reached (${tradesToday}/${settings.maxTradesPerDay}).`
  );

  const todayClosed = await prisma.trade.aggregate({
    where: { userId, status: "CLOSED", closedAt: { gte: startOfToday() } },
    _sum: { closedPnl: true },
  });
  const dailyPnl = todayClosed._sum.closedPnl ?? 0;
  const dailyLossLimit = balance * (settings.maxDailyLossPercent / 100);
  const dailyOk = dailyPnl >= -dailyLossLimit;
  add(
    "daily_loss",
    dailyOk,
    dailyOk
      ? `Today's realized P/L ${dailyPnl >= 0 ? "+" : ""}$${dailyPnl.toFixed(2)} is within the daily loss limit of $${dailyLossLimit.toFixed(2)}.`
      : `Today's realized loss ($${dailyPnl.toFixed(2)}) breached your ${settings.maxDailyLossPercent}% daily loss limit ($${dailyLossLimit.toFixed(2)}). Trading blocked until tomorrow.`
  );

  const peak = Math.max(balance, equity);
  const drawdown = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
  add(
    "max_drawdown",
    drawdown < settings.maxDrawdownPercent,
    drawdown < settings.maxDrawdownPercent
      ? `Current drawdown ${drawdown.toFixed(2)}% is within your ${settings.maxDrawdownPercent}% limit.`
      : `Account drawdown ${drawdown.toFixed(2)}% has reached your ${settings.maxDrawdownPercent}% maximum. Trading blocked.`
  );

  const approved = violations.length === 0;
  if (!approved) {
    await notify(
      userId,
      "RISK_LIMIT",
      "Trade blocked by risk engine",
      violations[0]
    );
  }

  return { approved, violations, checks, settings };
}

export function estimateRiskAmount(
  equity: number,
  riskPercent: number,
  entryPrice: number | null,
  stopLoss: number | null
): number {
  if (!entryPrice || !stopLoss || equity <= 0) return 0;
  const stopDistance = Math.abs(entryPrice - stopLoss);
  const riskFraction = stopDistance / entryPrice;
  const riskCapital = equity * (riskPercent / 100);
  return riskCapital;
}

export function positionSizeFromRisk(
  equity: number,
  riskPercent: number,
  entryPrice: number | null,
  stopLoss: number | null,
  maxLotSize: number
): number {
  if (!entryPrice || !stopLoss || entryPrice <= 0) return 0;
  const riskCapital = equity * (riskPercent / 100);
  const stopDistance = Math.abs(entryPrice - stopLoss);
  if (stopDistance <= 0) return 0;
  const raw = riskCapital / stopDistance;
  const normalized = raw / Math.max(entryPrice * 0.01, 1e-9);
  return Math.max(0.01, Math.min(maxLotSize, Number(normalized.toFixed(2))));
}
