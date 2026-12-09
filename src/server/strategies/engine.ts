import type { Candle } from "../deriv";
import {
  sma, ema, rsi as rsiCalc, macd as macdCalc, atr as atrCalc, bollinger, swingLevels,
  last, crossedUp, crossedDown,
} from "../indicators";
import { STRATEGY_MAP, type StrategyDefinition } from "./definitions";

export type StrategySignal = {
  direction: "BUY" | "SELL" | "NONE";
  entryPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  confidence: number;
  rationale: string[];
  indicators: Record<string, number | null>;
  evaluatedAt: number;
};

type Ctx = { candles: Candle[]; cfg: Record<string, any> };

function atrVal(ctx: Ctx, period = 14) {
  return last(atrCalc(ctx.candles, period));
}

function bodyOf(c: Candle) {
  return Math.abs(c.close - c.open);
}
function rangeOf(c: Candle) {
  return Math.max(c.high - c.low, 1e-10);
}

function evaluateTrendFollowing(ctx: Ctx): Partial<StrategySignal> {
  const closes = ctx.candles.map((c) => c.close);
  const fast = ema(closes, ctx.cfg.fastEma ?? 20);
  const slow = ema(closes, ctx.cfg.slowEma ?? 50);
  const a = atrVal(ctx, ctx.cfg.atrPeriod ?? 14);
  const f = last(fast), s = last(slow);
  const price = closes.at(-1)!;
  const rationale: string[] = [];
  if (f === null || s === null || a === null) return { direction: "NONE" };
  const separation = Math.abs(f - s) / price;
  const bull = f > s;
  rationale.push(`EMA${ctx.cfg.fastEma ?? 20} ${bull ? "above" : "below"} EMA${ctx.cfg.slowEma ?? 50} (separation ${(separation * 100).toFixed(2)}%)`);
  if (separation < 0.0015) return { direction: "NONE", rationale };
  const prev = ctx.candles.at(-2)!;
  const c = ctx.candles.at(-1)!;
  const touched = bull ? c.low <= f : c.high >= f;
  if (!touched) {
    rationale.push("No EMA20 pullback touch on the latest candle");
    return { direction: "NONE", rationale };
  }
  const confirmed = bull ? c.close > c.open : c.close < c.open;
  if (!confirmed) {
    rationale.push("Pullback candle did not close in trend direction");
    return { direction: "NONE", rationale };
  }
  const stop = bull ? c.close - ctx.cfg.atrStopMult * a : c.close + ctx.cfg.atrStopMult * a;
  const target = bull ? c.close + ctx.cfg.atrTargetMult * a : c.close - ctx.cfg.atrTargetMult * a;
  rationale.push(`EMA20 pullback confirmed with ${bull ? "bullish" : "bearish"} close at ${c.close}`);
  rationale.push(`ATR(14) = ${a.toFixed(4)} -> SL/TP scaled from volatility`);
  return { direction: bull ? "BUY" : "SELL", stopLoss: stop, takeProfit: target, confidence: 65, rationale, prevCandle: prev } as any;
}

function evaluateScalping(ctx: Ctx): Partial<StrategySignal> {
  const closes = ctx.candles.map((c) => c.close);
  const bb = bollinger(closes, ctx.cfg.bbPeriod ?? 20, ctx.cfg.bbMult ?? 2);
  const e9 = last(ema(closes, 9));
  const a = atrVal(ctx);
  const c = ctx.candles.at(-1)!;
  const rationale: string[] = [];
  const up = last(bb.upper), lo = last(bb.lower), mid = last(bb.mid);
  if (up === null || lo === null || mid === null || e9 === null || a === null) return { direction: "NONE" };
  const widths = bb.upper.map((u, i) => (u !== null && bb.lower[i] !== null ? u - (bb.lower[i] as number) : null));
  const widthAvg = last(sma(widths.map((w) => (w === null ? 0 : w)), 20));
  const squeezed = widthAvg !== null && up - lo <= widthAvg * 1.1;
  rationale.push(`Bollinger width ${(up - lo).toFixed(4)} vs average ${(widthAvg ?? 0).toFixed(4)} ${squeezed ? "(squeeze)" : "(no squeeze)"}`);
  if (!squeezed) return { direction: "NONE", rationale };
  const bull = c.close > up;
  const bear = c.close < lo;
  if (!bull && !bear) {
    rationale.push("Close inside the bands - no breakout");
    return { direction: "NONE", rationale };
  }
  const momOk = bull ? c.close > e9 : c.close < e9;
  if (!momOk) {
    rationale.push("Breakout not confirmed by EMA9 position");
    return { direction: "NONE", rationale };
  }
  rationale.push(`Band breakout ${bull ? "upward" : "downward"} confirmed by EMA9 alignment`);
  return {
    direction: bull ? "BUY" : "SELL",
    stopLoss: mid,
    takeProfit: bull ? c.close + ctx.cfg.atrTargetMult * a : c.close - ctx.cfg.atrTargetMult * a,
    confidence: 60,
    rationale,
  };
}

function evaluateMaCrossover(ctx: Ctx): Partial<StrategySignal> {
  const closes = ctx.candles.map((c) => c.close);
  const fast = sma(closes, ctx.cfg.fastSma ?? 10);
  const slowS = sma(closes, ctx.cfg.slowSma ?? 30);
  const base = sma(closes, ctx.cfg.baselineSma ?? 100);
  const a = atrVal(ctx, ctx.cfg.atrPeriod ?? 14);
  const price = closes.at(-1)!;
  const b = last(base);
  const rationale: string[] = [];
  if (a === null || b === null) return { direction: "NONE" };
  const up = crossedUp(fast, slowS);
  const down = crossedDown(fast, slowS);
  if (!up && !down) {
    rationale.push("No SMA crossover on the latest candle");
    return { direction: "NONE", rationale };
  }
  const bull = up;
  const filterOk = bull ? price > b : price < b;
  rationale.push(`SMA${ctx.cfg.fastSma ?? 10} ${bull ? "crossed above" : "crossed below"} SMA${ctx.cfg.slowSma ?? 30}`);
  if (!filterOk) {
    rationale.push(`Price is ${bull ? "not above" : "not below"} SMA${ctx.cfg.baselineSma ?? 100} baseline - filtered`);
    return { direction: "NONE", rationale };
  }
  rationale.push("Long-term baseline filter passed");
  return {
    direction: bull ? "BUY" : "SELL",
    stopLoss: bull ? price - ctx.cfg.atrStopMult * a : price + ctx.cfg.atrStopMult * a,
    takeProfit: bull ? price + ctx.cfg.atrTargetMult * a : price - ctx.cfg.atrTargetMult * a,
    confidence: 62,
    rationale,
  };
}

function evaluateRsiReversal(ctx: Ctx): Partial<StrategySignal> {
  const closes = ctx.candles.map((c) => c.close);
  const r = rsiCalc(closes, ctx.cfg.rsiPeriod ?? 14);
  const mean = sma(closes, 20);
  const a = atrVal(ctx, ctx.cfg.atrPeriod ?? 14);
  const rationale: string[] = [];
  const r1 = r.at(-1), r2 = r.at(-2), r3 = r.at(-3);
  if (r1 == null || r2 == null || r3 == null || a == null) return { direction: "NONE" };
  const ob = ctx.cfg.overbought ?? 70;
  const os = ctx.cfg.oversold ?? 30;
  let bull: boolean | null = null;
  if (r3 < os && r2 < os && r1 > os) bull = true;
  else if (r3 > ob && r2 > ob && r1 < ob) bull = false;
  rationale.push(`RSI path ${r3?.toFixed(1)} -> ${r2?.toFixed(1)} -> ${r1?.toFixed(1)}`);
  if (bull === null) {
    rationale.push(`No RSI exhaustion recovery through ${os}/${ob}`);
    return { direction: "NONE", rationale };
  }
  const c = ctx.candles.at(-1)!;
  const confirmed = bull ? c.close > c.open : c.close < c.open;
  if (!confirmed) {
    rationale.push("Reversal candle not confirmed in direction");
    return { direction: "NONE", rationale };
  }
  const m = last(mean);
  const target = m !== null ? (bull ? Math.min(m, c.close + ctx.cfg.atrTargetMult * a) : Math.max(m, c.close - ctx.cfg.atrTargetMult * a)) : bull ? c.close + ctx.cfg.atrTargetMult * a : c.close - ctx.cfg.atrTargetMult * a;
  rationale.push("RSI exhaustion recovery with directional confirmation candle");
  return {
    direction: bull ? "BUY" : "SELL",
    stopLoss: bull ? c.close - ctx.cfg.atrStopMult * a : c.close + ctx.cfg.atrStopMult * a,
    takeProfit: target,
    confidence: 60,
    rationale,
  };
}

function evaluateMacdMomentum(ctx: Ctx): Partial<StrategySignal> {
  const closes = ctx.candles.map((c) => c.close);
  const m = macdCalc(closes, ctx.cfg.fast ?? 12, ctx.cfg.slow ?? 26, ctx.cfg.signal ?? 9);
  const e50 = last(ema(closes, 50));
  const a = atrVal(ctx, ctx.cfg.atrPeriod ?? 14);
  const price = closes.at(-1)!;
  const rationale: string[] = [];
  if (a === null) return { direction: "NONE", rationale };
  const up = crossedUp(m.macdLine, m.signalLine);
  const down = crossedDown(m.macdLine, m.signalLine);
  if (!up && !down) {
    rationale.push("No MACD signal-line crossover");
    return { direction: "NONE", rationale };
  }
  const bull = up;
  const h1 = m.histogram.at(-1), h0 = m.histogram.at(-2);
  const expanding = h1 != null && h0 != null && Math.abs(h1) > Math.abs(h0);
  if (!expanding) {
    rationale.push("Histogram not expanding - momentum fading");
    return { direction: "NONE", rationale };
  }
  if (e50 === null || (bull ? price <= e50 : price >= e50)) {
    rationale.push("Price on wrong side of EMA50 - context filter failed");
    return { direction: "NONE", rationale };
  }
  rationale.push(`MACD ${bull ? "bullish" : "bearish"} crossover with expanding histogram; EMA50 context aligned`);
  return {
    direction: bull ? "BUY" : "SELL",
    stopLoss: bull ? price - ctx.cfg.atrStopMult * a : price + ctx.cfg.atrStopMult * a,
    takeProfit: bull ? price + ctx.cfg.atrTargetMult * a : price - ctx.cfg.atrTargetMult * a,
    confidence: 63,
    rationale,
  };
}

function evaluateBreakout(ctx: Ctx): Partial<StrategySignal> {
  const period = ctx.cfg.channelPeriod ?? 20;
  const candles = ctx.candles;
  const a = atrVal(ctx, ctx.cfg.atrPeriod ?? 14);
  const c = candles.at(-1)!;
  const prior = candles.slice(-period - 1, -1);
  const hi = Math.max(...prior.map((x) => x.high));
  const lo = Math.min(...prior.map((x) => x.low));
  const avgRange = candles.slice(-11, -1).reduce((s, x) => s + rangeOf(x), 0) / 10;
  const rationale: string[] = [];
  if (a === null) return { direction: "NONE" };
  const buffer = ctx.cfg.bufferMult ?? 0.25;
  const bull = c.close > hi + buffer * a;
  const bear = c.close < lo - buffer * a;
  rationale.push(`Donchian(${period}) high ${hi.toFixed(4)} / low ${lo.toFixed(4)}; close ${c.close.toFixed(4)}`);
  if (!bull && !bear) {
    rationale.push("Close inside the channel - no breakout");
    return { direction: "NONE", rationale };
  }
  if (rangeOf(c) <= avgRange) {
    rationale.push("Breakout candle range not expanding - weak breakout");
    return { direction: "NONE", rationale };
  }
  const stopWide = Math.max(ctx.cfg.atrStopMult * a, bull ? c.high - c.low : c.high - c.low);
  rationale.push("Decisive expansion candle beyond channel boundary");
  return {
    direction: bull ? "BUY" : "SELL",
    stopLoss: bull ? c.close - stopWide : c.close + stopWide,
    takeProfit: bull ? c.close + ctx.cfg.atrTargetMult * a : c.close - ctx.cfg.atrTargetMult * a,
    confidence: 58,
    rationale,
  };
}

function evaluateSupportResistance(ctx: Ctx): Partial<StrategySignal> {
  const candles = ctx.candles;
  const a = atrVal(ctx);
  const lookback = ctx.cfg.lookback ?? 30;
  const window = candles.slice(-lookback);
  const levels = swingLevels(window, lookback);
  const c = candles.at(-1)!;
  const prev = candles.at(-2)!;
  const rationale: string[] = [];
  if (a === null) return { direction: "NONE" };
  const proximity = (ctx.cfg.proximityMult ?? 0.3) * a;
  const breakDist = (ctx.cfg.breakMult ?? 0.5) * a;
  const nearSupport = Math.abs(c.low - levels.support) <= proximity || Math.abs(prev.low - levels.support) <= proximity;
  const nearResistance = Math.abs(c.high - levels.resistance) <= proximity || Math.abs(prev.high - levels.resistance) <= proximity;
  rationale.push(`Swing support ${levels.support.toFixed(4)}, resistance ${levels.resistance.toFixed(4)}, ATR ${a.toFixed(4)}`);
  if (c.close > levels.resistance + breakDist) {
    rationale.push("Decisive close above resistance - breakout mode");
    return { direction: "BUY", stopLoss: levels.resistance - a * (ctx.cfg.atrStopMult ?? 1), takeProfit: c.close + 2 * a, confidence: 58, rationale };
  }
  if (c.close < levels.support - breakDist) {
    rationale.push("Decisive close below support - breakdown mode");
    return { direction: "SELL", stopLoss: levels.support + a * (ctx.cfg.atrStopMult ?? 1), takeProfit: c.close - 2 * a, confidence: 58, rationale };
  }
  const bullRejection = nearSupport && c.close > c.open && (Math.min(c.open, c.close) - c.low) > bodyOf(c);
  const bearRejection = nearResistance && c.close < c.open && (c.high - Math.max(c.open, c.close)) > bodyOf(c);
  if (bullRejection) {
    rationale.push("Bullish rejection candle at validated support");
    return { direction: "BUY", stopLoss: levels.support - a, takeProfit: levels.resistance, confidence: 60, rationale };
  }
  if (bearRejection) {
    rationale.push("Bearish rejection candle at validated resistance");
    return { direction: "SELL", stopLoss: levels.resistance + a, takeProfit: levels.support, confidence: 60, rationale };
  }
  rationale.push("Price not reacting at a validated level");
  return { direction: "NONE", rationale };
}

function evaluateSmartMoney(ctx: Ctx): Partial<StrategySignal> {
  const candles = ctx.candles;
  const lb = ctx.cfg.swingLookback ?? 5;
  const a = atrVal(ctx);
  const c = candles.at(-1)!;
  const rationale: string[] = [];
  if (a === null || candles.length < lb * 2 + 3) return { direction: "NONE" };
  const priorWindow = candles.slice(-(lb * 2 + 2), -1);
  const swingHigh = Math.max(...priorWindow.slice(0, lb).map((x) => x.high));
  const swingLow = Math.min(...priorWindow.slice(0, lb).map((x) => x.low));
  const sweptHigh = c.high > swingHigh && c.close < swingHigh;
  const sweptLow = c.low < swingLow && c.close > swingLow;
  rationale.push(`Swing high ${swingHigh.toFixed(4)}, swing low ${swingLow.toFixed(4)}`);
  const body = bodyOf(c);
  const displacement = body >= (ctx.cfg.bodyRatio ?? 0.7) * rangeOf(c);
  if (sweptLow && displacement && c.close > c.open) {
    rationale.push("Liquidity sweep below swing low followed by bullish displacement candle");
    return { direction: "BUY", stopLoss: c.low - (ctx.cfg.atrStopBuffer ?? 0.2) * a, takeProfit: c.close + (ctx.cfg.atrTargetMult ?? 3) * a, confidence: 66, rationale };
  }
  if (sweptHigh && displacement && c.close < c.open) {
    rationale.push("Liquidity sweep above swing high followed by bearish displacement candle");
    return { direction: "SELL", stopLoss: c.high + (ctx.cfg.atrStopBuffer ?? 0.2) * a, takeProfit: c.close - (ctx.cfg.atrTargetMult ?? 3) * a, confidence: 66, rationale };
  }
  rationale.push(sweptHigh || sweptLow ? "Sweep without valid displacement candle" : "No liquidity sweep detected");
  return { direction: "NONE", rationale };
}

function evaluatePriceAction(ctx: Ctx): Partial<StrategySignal> {
  const candles = ctx.candles;
  const a = atrVal(ctx);
  const e9 = ema(candles.map((x) => x.close), 9);
  const c = candles.at(-1)!;
  const p = candles.at(-2)!;
  const rationale: string[] = [];
  if (a === null) return { direction: "NONE" };
  const e1 = e9.at(-1), e0 = e9.at(-2);
  const slopeUp = e1 != null && e0 != null && e1 > e0;
  const body = bodyOf(c);
  const upperWick = c.high - Math.max(c.open, c.close);
  const lowerWick = Math.min(c.open, c.close) - c.low;
  const runUp = candles.slice(-(ctx.cfg.exhaustionCandles ?? 3) - 1, -1).every((x) => x.close > x.open);
  const runDown = candles.slice(-(ctx.cfg.exhaustionCandles ?? 3) - 1, -1).every((x) => x.close < x.open);
  const pinBull = lowerWick >= (ctx.cfg.wickBodyRatio ?? 2) * Math.max(body, 1e-9);
  const pinBear = upperWick >= (ctx.cfg.wickBodyRatio ?? 2) * Math.max(body, 1e-9);
  const engulfBull = c.close > c.open && p.close < p.open && c.close > p.open && c.open <= p.close;
  const engulfBear = c.close < c.open && p.close > p.open && c.close < p.open && c.open >= p.close;
  if ((pinBull || engulfBull) && slopeUp) {
    rationale.push(pinBull ? "Bullish pin bar with EMA9 slope up" : "Bullish engulfing with EMA9 slope up");
    return { direction: "BUY", stopLoss: c.low - (ctx.cfg.atrStopBuffer ?? 0.2) * a, takeProfit: c.close + (ctx.cfg.atrTargetMult ?? 2) * a, confidence: 59, rationale };
  }
  if ((pinBear || engulfBear) && !slopeUp) {
    rationale.push(pinBear ? "Bearish pin bar with EMA9 slope down" : "Bearish engulfing with EMA9 slope down");
    return { direction: "SELL", stopLoss: c.high + (ctx.cfg.atrStopBuffer ?? 0.2) * a, takeProfit: c.close - (ctx.cfg.atrTargetMult ?? 2) * a, confidence: 59, rationale };
  }
  rationale.push(runUp && pinBear ? "Pin bar against exhaustion run - no EMA alignment" : "No qualifying pattern at this location");
  return { direction: "NONE", rationale };
}

function evaluateCustomAi(ctx: Ctx): Partial<StrategySignal> {
  const closes = ctx.candles.map((c) => c.close);
  const price = closes.at(-1)!;
  const a = atrVal(ctx);
  const f = last(ema(closes, 20)), s = last(ema(closes, 50));
  const m = macdCalc(closes);
  const r = last(rsiCalc(closes, 14));
  const bb = bollinger(closes, 20, 2);
  const levels = swingLevels(ctx.candles, 20);
  const rationale: string[] = [];
  if (a === null || f === null || s === null || r === null) return { direction: "NONE" };
  let score = 0;
  let agree = 0;
  const votes: string[] = [];
  if (f > s) { score += 30; agree++; votes.push("EMA structure bullish (+30)"); } else { score -= 30; votes.push("EMA structure bearish (-30)"); }
  const h = last(m.histogram);
  const mSig = last(m.macdLine), sSig = last(m.signalLine);
  if (mSig !== null && sSig !== null && mSig > sSig) { score += 25; agree++; votes.push("MACD momentum bullish (+25)"); } else { score -= 25; votes.push("MACD momentum bearish (-25)"); }
  if (r < 30) { score += 20; agree++; votes.push("RSI oversold recovery zone (+20)"); }
  else if (r > 70) { score -= 20; votes.push("RSI overbought zone (-20)"); }
  else if (r > 50) { score += 10; votes.push("RSI above midline (+10)"); } else { score -= 10; votes.push("RSI below midline (-10)"); }
  const u = last(bb.upper), l = last(bb.lower);
  if (u !== null && l !== null) {
    const pos = (price - l) / (u - l);
    if (pos < 0.2) { score += 15; agree++; votes.push("Price at lower Bollinger band (+15)"); }
    else if (pos > 0.8) { score -= 15; votes.push("Price at upper Bollinger band (-15)"); }
  }
  const range = levels.resistance - levels.support || 1e-9;
  const posInRange = (price - levels.support) / range;
  if (posInRange < 0.25) { score += 10; agree++; votes.push("Near swing support (+10)"); }
  else if (posInRange > 0.75) { score -= 10; votes.push("Near swing resistance (-10)"); }
  rationale.push(`Confluence score ${score}/100: ${votes.join("; ")}`);
  const min = ctx.cfg.minScore ?? 70;
  if (score >= min && agree >= 3) {
    return { direction: "BUY", stopLoss: price - (ctx.cfg.atrStopMult ?? 2) * a, takeProfit: price + (ctx.cfg.atrTargetMult ?? 2.5) * a, confidence: Math.min(90, 50 + Math.abs(score) / 4), rationale };
  }
  if (score <= -min && agree >= 3) {
    return { direction: "SELL", stopLoss: price + (ctx.cfg.atrStopMult ?? 2) * a, takeProfit: price - (ctx.cfg.atrTargetMult ?? 2.5) * a, confidence: Math.min(90, 50 + Math.abs(score) / 4), rationale };
  }
  rationale.push(`Below minimum confluence threshold (${min}) or fewer than 3 agreeing components`);
  return { direction: "NONE", rationale };
}

const EVALUATORS: Record<string, (ctx: Ctx) => Partial<StrategySignal>> = {
  "trend-following": evaluateTrendFollowing,
  scalping: evaluateScalping,
  "ma-crossover": evaluateMaCrossover,
  "rsi-reversal": evaluateRsiReversal,
  "macd-momentum": evaluateMacdMomentum,
  breakout: evaluateBreakout,
  "support-resistance": evaluateSupportResistance,
  "smart-money": evaluateSmartMoney,
  "price-action": evaluatePriceAction,
  "custom-ai": evaluateCustomAi,
};

export function evaluateStrategy(
  definition: StrategyDefinition,
  candles: Candle[],
  config: Record<string, unknown>
): StrategySignal {
  const cfg = { ...definition.defaultConfig, ...config };
  const evaluator = EVALUATORS[definition.id];
  const price = candles.at(-1)?.close ?? 0;
  const base: StrategySignal = {
    direction: "NONE",
    entryPrice: price,
    stopLoss: null,
    takeProfit: null,
    confidence: 0,
    rationale: [],
    indicators: {},
    evaluatedAt: Date.now(),
  };
  if (!evaluator || candles.length < 60) {
    base.rationale.push("Insufficient candle history to evaluate strategy rules (need at least 60 candles)");
    return base;
  }
  const partial = evaluator({ candles, cfg });
  return { ...base, ...partial, entryPrice: price, evaluatedAt: Date.now() };
}
