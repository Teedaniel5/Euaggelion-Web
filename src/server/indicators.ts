import type { Candle } from "./deriv";

export function sma(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    out.push(i >= period - 1 ? sum / period : null);
  }
  return out;
}

export function ema(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = [];
  const k = 2 / (period + 1);
  let prev: number | null = null;
  for (let i = 0; i < values.length; i++) {
    if (i < period - 1) {
      out.push(null);
      continue;
    }
    if (prev === null) {
      const seed = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
      prev = seed;
    } else {
      prev = values[i] * k + prev * (1 - k);
    }
    out.push(prev);
  }
  return out;
}

export function rsi(values: number[], period = 14): (number | null)[] {
  const out: (number | null)[] = [null];
  let gains = 0;
  let losses = 0;
  for (let i = 1; i < values.length; i++) {
    const diff = values[i] - values[i - 1];
    const gain = Math.max(diff, 0);
    const loss = Math.max(-diff, 0);
    if (i <= period) {
      gains += gain;
      losses += loss;
      out.push(i === period ? 100 - 100 / (1 + gains / period / (losses / period || 1e-10)) : null);
    } else {
      gains = (gains * (period - 1) + gain) / period;
      losses = (losses * (period - 1) + loss) / period;
      const rs = gains / (losses || 1e-10);
      out.push(100 - 100 / (1 + rs));
    }
  }
  return out;
}

export function macd(values: number[], fast = 12, slow = 26, signalPeriod = 9) {
  const emaFast = ema(values, fast);
  const emaSlow = ema(values, slow);
  const macdLine: (number | null)[] = values.map((_, i) =>
    emaFast[i] !== null && emaSlow[i] !== null ? (emaFast[i] as number) - (emaSlow[i] as number) : null
  );
  const defined = macdLine.filter((v): v is number => v !== null);
  const signalDefined = ema(defined, signalPeriod);
  const offset = macdLine.length - defined.length;
  const signalLine: (number | null)[] = values.map((_, i) =>
    i >= offset ? signalDefined[i - offset] ?? null : null
  );
  const histogram: (number | null)[] = values.map((_, i) =>
    macdLine[i] !== null && signalLine[i] !== null
      ? (macdLine[i] as number) - (signalLine[i] as number)
      : null
  );
  return { macdLine, signalLine, histogram };
}

export function atr(candles: Candle[], period = 14): (number | null)[] {
  const trs: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    if (i === 0) {
      trs.push(candles[i].high - candles[i].low);
    } else {
      const prevClose = candles[i - 1].close;
      trs.push(
        Math.max(
          candles[i].high - candles[i].low,
          Math.abs(candles[i].high - prevClose),
          Math.abs(candles[i].low - prevClose)
        )
      );
    }
  }
  return sma(trs, period);
}

export function bollinger(values: number[], period = 20, mult = 2) {
  const mid = sma(values, period);
  const upper: (number | null)[] = [];
  const lower: (number | null)[] = [];
  for (let i = 0; i < values.length; i++) {
    if (mid[i] === null) {
      upper.push(null);
      lower.push(null);
      continue;
    }
    const window = values.slice(i - period + 1, i + 1);
    const mean = mid[i] as number;
    const variance = window.reduce((a, b) => a + (b - mean) ** 2, 0) / period;
    const sd = Math.sqrt(variance);
    upper.push(mean + mult * sd);
    lower.push(mean - mult * sd);
  }
  return { upper, mid, lower };
}

export function swingLevels(candles: Candle[], lookback = 20) {
  const window = candles.slice(-lookback);
  const highs = window.map((c) => c.high);
  const lows = window.map((c) => c.low);
  return {
    resistance: Math.max(...highs),
    support: Math.min(...lows),
    recentHigh: highs[highs.length - 1],
    recentLow: lows[lows.length - 1],
  };
}

export function last<T>(arr: (T | null)[]): T | null {
  for (let i = arr.length - 1; i >= 0; i--) {
    if (arr[i] !== null) return arr[i] as T;
  }
  return null;
}

export function crossedUp(fast: (number | null)[], slow: (number | null)[]): boolean {
  const n = fast.length;
  if (n < 2) return false;
  const f1 = fast[n - 1];
  const s1 = slow[n - 1];
  const f0 = fast[n - 2];
  const s0 = slow[n - 2];
  if (f1 === null || s1 === null || f0 === null || s0 === null) return false;
  return f0 <= s0 && f1 > s1;
}

export function crossedDown(fast: (number | null)[], slow: (number | null)[]): boolean {
  const n = fast.length;
  if (n < 2) return false;
  const f1 = fast[n - 1];
  const s1 = slow[n - 1];
  const f0 = fast[n - 2];
  const s0 = slow[n - 2];
  if (f1 === null || s1 === null || f0 === null || s0 === null) return false;
  return f0 >= s0 && f1 < s1;
}
