import { prisma } from "./db";
import { STRATEGY_MAP } from "./strategies/definitions";
import { evaluateStrategy } from "./strategies/engine";
import { fetchCandles, GRANULARITY } from "./marketData";
import type { Candle } from "./deriv";
import type { StrategyDefinition } from "./strategies/definitions";

export type BacktestTrade = {
  index: number;
  direction: "BUY" | "SELL";
  entryTime: number;
  entryPrice: number;
  exitTime: number;
  exitPrice: number;
  stopLoss: number;
  takeProfit: number;
  pnl: number;
  outcome: "WIN" | "LOSS";
};

export type BacktestResult = {
  source: string;
  instrument: string;
  timeframe: string;
  strategyId: string;
  candlesTested: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRate: number;
  netPnl: number;
  maxDrawdown: number;
  profitFactor: number;
  avgRiskReward: number;
  equityCurve: { time: number; equity: number }[];
  trades: BacktestTrade[];
  disclaimer: string;
};

export function runBacktestOnCandles(
  definition: StrategyDefinition,
  candles: Candle[],
  config: Record<string, unknown>,
  startEquity = 10000,
  riskPercent = 1
): Omit<BacktestResult, "source" | "instrument" | "timeframe" | "strategyId" | "candlesTested" | "disclaimer"> {
  const trades: BacktestTrade[] = [];
  const warmup = 60;
  const cooldown = 5;
  let equity = startEquity;
  let peak = startEquity;
  let maxDd = 0;
  let lastExitIndex = -Infinity;
  const equityCurve: { time: number; equity: number }[] = [];

  for (let i = warmup; i < candles.length - 1; i++) {
    if (i - lastExitIndex < cooldown) continue;
    const window = candles.slice(0, i + 1);
    const signal = evaluateStrategy(definition, window, config);
    if (signal.direction === "NONE" || !signal.stopLoss || !signal.takeProfit) continue;

    const entry = candles[i].close;
    const stopDistance = Math.abs(entry - signal.stopLoss);
    if (stopDistance <= 0) continue;
    const riskAmount = equity * (riskPercent / 100);
    const pnlPerUnit = riskAmount / stopDistance;

    let exitPrice: number | null = null;
    let exitTime = candles[i + 1].time;
    for (let j = i + 1; j < candles.length; j++) {
      const c = candles[j];
      if (signal.direction === "BUY") {
        if (c.low <= signal.stopLoss) { exitPrice = signal.stopLoss; exitTime = c.time; break; }
        if (c.high >= signal.takeProfit) { exitPrice = signal.takeProfit; exitTime = c.time; break; }
      } else {
        if (c.high >= signal.stopLoss) { exitPrice = signal.stopLoss; exitTime = c.time; break; }
        if (c.low <= signal.takeProfit) { exitPrice = signal.takeProfit; exitTime = c.time; break; }
      }
    }
    if (exitPrice === null) {
      const lastC = candles.at(-1)!;
      exitPrice = lastC.close;
      exitTime = lastC.time;
    }

    const move = signal.direction === "BUY" ? exitPrice - entry : entry - exitPrice;
    const pnl = move * pnlPerUnit;
    equity += pnl;
    peak = Math.max(peak, equity);
    const dd = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
    maxDd = Math.max(maxDd, dd);
    equityCurve.push({ time: exitTime, equity: Number(equity.toFixed(2)) });
    trades.push({
      index: i,
      direction: signal.direction,
      entryTime: candles[i].time,
      entryPrice: entry,
      exitTime,
      exitPrice,
      stopLoss: signal.stopLoss,
      takeProfit: signal.takeProfit,
      pnl: Number(pnl.toFixed(2)),
      outcome: pnl > 0 ? "WIN" : "LOSS",
    });
    lastExitIndex = i;
  }

  const wins = trades.filter((t) => t.outcome === "WIN");
  const losses = trades.filter((t) => t.outcome === "LOSS");
  const grossProfit = wins.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));
  const avgWin = wins.length ? grossProfit / wins.length : 0;
  const avgLoss = losses.length ? grossLoss / losses.length : 0;

  return {
    totalTrades: trades.length,
    winningTrades: wins.length,
    losingTrades: losses.length,
    winRate: trades.length ? (wins.length / trades.length) * 100 : 0,
    netPnl: Number((equity - startEquity).toFixed(2)),
    maxDrawdown: Number(maxDd.toFixed(2)),
    profitFactor: grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : grossProfit > 0 ? Infinity : 0,
    avgRiskReward: avgLoss > 0 ? Number((avgWin / avgLoss).toFixed(2)) : 0,
    equityCurve,
    trades: trades.slice(-100),
  };
}

export async function runBacktest(params: {
  userId: string;
  strategyId: string;
  instrument: string;
  timeframe: string;
  dateFrom: Date;
  dateTo: Date;
  config?: Record<string, unknown>;
  riskPercent?: number;
}): Promise<BacktestResult> {
  const definition = STRATEGY_MAP.get(params.strategyId);
  if (!definition) throw new Error("Unknown strategy");
  const snapshot = await fetchCandles(params.instrument, params.timeframe, 1000);
  if (snapshot.source === "unavailable" || snapshot.candles.length < 100) {
    throw new Error(`Insufficient historical data for ${params.instrument}: ${snapshot.error ?? "no candles returned"}`);
  }
  const fromSec = params.dateFrom.getTime() / 1000;
  const toSec = params.dateTo.getTime() / 1000;
  const filtered = snapshot.candles.filter((c) => c.time >= fromSec && c.time <= toSec);
  const candles = filtered.length > 100 ? filtered : snapshot.candles;

  const core = runBacktestOnCandles(definition, candles, params.config ?? definition.defaultConfig, 10000, params.riskPercent ?? 1);

  const result: BacktestResult = {
    ...core,
    source: snapshot.source,
    instrument: params.instrument,
    timeframe: params.timeframe,
    strategyId: params.strategyId,
    candlesTested: candles.length,
    disclaimer:
      "HISTORICAL SIMULATION - these results are generated from historical candle data using fixed rules. They are not live performance and do not predict future results. Past performance never guarantees future outcomes.",
  };

  await prisma.backtestRun.create({
    data: {
      userId: params.userId,
      strategyId: params.strategyId,
      instrument: params.instrument,
      timeframe: params.timeframe,
      dateFrom: params.dateFrom,
      dateTo: params.dateTo,
      params: (params.config ?? definition.defaultConfig) as object,
      result: {
        totalTrades: result.totalTrades,
        winRate: result.winRate,
        netPnl: result.netPnl,
        maxDrawdown: result.maxDrawdown,
        profitFactor: Number.isFinite(result.profitFactor) ? result.profitFactor : 999,
        avgRiskReward: result.avgRiskReward,
        equityCurve: result.equityCurve,
        trades: result.trades.slice(0, 50),
      } as object,
    },
  });

  return result;
}

export const TIMEFRAME_OPTIONS = Object.keys(GRANULARITY);
