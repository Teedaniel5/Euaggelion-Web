import { getCandles, getSpot, listActiveSymbols, DerivError, type Candle } from "./deriv";

export const GRANULARITY: Record<string, number> = {
  M1: 60,
  M5: 300,
  M15: 900,
  M30: 1800,
  H1: 3600,
  H4: 14400,
  D1: 86400,
};

export const POPULAR_SYMBOLS = [
  "R_75",
  "R_100",
  "R_50",
  "R_25",
  "R_10",
  "BOOM500",
  "CRASH500",
  "stpRNG",
  "1HZ75V",
  "1HZ100V",
];

const SYMBOL_LABELS: Record<string, string> = {
  R_75: "Volatility 75 Index",
  R_100: "Volatility 100 Index",
  R_50: "Volatility 50 Index",
  R_25: "Volatility 25 Index",
  R_10: "Volatility 10 Index",
  BOOM500: "Boom 500 Index",
  CRASH500: "Crash 500 Index",
  stpRNG: "Step Index",
  "1HZ75V": "Volatility 75 (1s) Index",
  "1HZ100V": "Volatility 100 (1s) Index",
};

export function symbolLabel(symbol: string) {
  return SYMBOL_LABELS[symbol] ?? symbol;
}

export type MarketSnapshot = {
  source: "deriv_api" | "unavailable";
  symbol: string;
  candles: Candle[];
  spot: number | null;
  error?: string;
};

export async function fetchCandles(symbol: string, timeframe: string, count = 200): Promise<MarketSnapshot> {
  const granularity = GRANULARITY[timeframe] ?? 900;
  try {
    const candles = await getCandles(symbol, granularity, count);
    return { source: "deriv_api", symbol, candles, spot: candles.at(-1)?.close ?? null };
  } catch (error) {
    const message = error instanceof DerivError ? error.message : "Market data source unavailable";
    return { source: "unavailable", symbol, candles: [], spot: null, error: message };
  }
}

export async function fetchSpot(symbol: string): Promise<number | null> {
  try {
    return await getSpot(symbol);
  } catch {
    return null;
  }
}

export async function fetchInstruments() {
  try {
    const symbols = await listActiveSymbols();
    return symbols.map((s) => ({
      symbol: s.symbol,
      name: s.display_name,
      market: s.market_display_name,
      open: s.exchange_is_open === 1,
    }));
  } catch {
    return POPULAR_SYMBOLS.map((symbol) => ({
      symbol,
      name: symbolLabel(symbol),
      market: "Synthetic Indices",
      open: true,
    }));
  }
}
