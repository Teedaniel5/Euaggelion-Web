export type StrategyDefinition = {
  id: string;
  name: string;
  tagline: string;
  description: string;
  methodology: string;
  marketConditions: string[];
  instruments: string[];
  timeframes: string[];
  indicators: string[];
  entryConditions: string[];
  exitConditions: string[];
  stopLossRules: string[];
  takeProfitRules: string[];
  riskLevel: string;
  defaultConfig: Record<string, unknown>;
};

export const STRATEGIES: StrategyDefinition[] = [
  {
    id: "trend-following",
    name: "Trend Following Strategy",
    tagline: "Ride established directional momentum with EMA structure confirmation",
    description:
      "Identifies markets in a sustained trend and enters in the direction of the trend after pullbacks. Uses a fast/slow EMA pair for directional bias and an ADX-style momentum filter implemented through EMA separation to avoid choppy conditions.",
    methodology:
      "EMA trend bias (EMA20 vs EMA50) combined with a pullback-entry model. Trades only in the direction of the dominant EMA structure and only when momentum separation confirms the trend is not flat.",
    marketConditions: ["Trending markets", "Sustained directional momentum"],
    instruments: ["R_75", "R_100", "R_50", "R_25", "1HZ75V", "1HZ100V"],
    timeframes: ["M15", "M30", "H1", "H4"],
    indicators: ["EMA 20", "EMA 50", "ATR 14"],
    entryConditions: [
      "EMA20 is above EMA50 (uptrend) or below (downtrend) with separation greater than 0.15% of price",
      "Price pulls back to touch the EMA20 and closes back in the trend direction",
      "Entry on the close of the confirmation candle",
    ],
    exitConditions: [
      "EMA20 crosses EMA50 against the position",
      "Stop-loss or take-profit hit",
    ],
    stopLossRules: ["Initial stop-loss at 1.5x ATR(14) below entry (long) or above entry (short)"],
    takeProfitRules: ["Take-profit at 2.5x ATR(14), minimum 1.5:1 reward-to-risk"],
    riskLevel: "MEDIUM",
    defaultConfig: { fastEma: 20, slowEma: 50, atrPeriod: 14, atrStopMult: 1.5, atrTargetMult: 2.5 },
  },
  {
    id: "scalping",
    name: "Scalping Strategy",
    tagline: "Fast short-horizon entries on micro momentum bursts",
    description:
      "A high-frequency short-horizon strategy that targets small moves on low timeframes using Bollinger Band expansion and a fast momentum confirmation. Designed for synthetic indices with continuous tick flow.",
    methodology:
      "Bollinger Band(20,2) squeeze-break with a 3-period momentum confirmation. Exits quickly at fixed small targets to avoid exposure.",
    marketConditions: ["Active markets", "Expanding volatility"],
    instruments: ["R_10", "R_25", "R_50", "1HZ100V"],
    timeframes: ["M1", "M5"],
    indicators: ["Bollinger Bands 20/2", "Momentum 3", "EMA 9"],
    entryConditions: [
      "Price closes outside the Bollinger Band after a squeeze (band width below its 20-period average)",
      "Momentum(3) confirms direction of the breakout",
      "Close beyond EMA9 in breakout direction",
    ],
    exitConditions: ["Fixed pip-style target reached", "Opposite band touched", "Time stop after 30 minutes"],
    stopLossRules: ["Stop-loss at the middle band (20 SMA) at entry time"],
    takeProfitRules: ["Take-profit at 1.2x the ATR(14) value, fixed small target"],
    riskLevel: "HIGH",
    defaultConfig: { bbPeriod: 20, bbMult: 2, momentumPeriod: 3, atrTargetMult: 1.2, maxHoldMinutes: 30 },
  },
  {
    id: "ma-crossover",
    name: "Moving Average Crossover",
    tagline: "Classic dual moving average crossover with trend filter",
    description:
      "The textbook dual moving average system. Generates an entry when the fast SMA crosses the slow SMA and filters entries against a longer-term trend baseline to reduce whipsaw trades.",
    methodology:
      "SMA(10) / SMA(30) crossover entries filtered by price position relative to SMA(100) long-term baseline.",
    marketConditions: ["Trending or rotating markets"],
    instruments: ["R_75", "R_100", "R_50", "BOOM500", "CRASH500"],
    timeframes: ["M15", "M30", "H1", "H4", "D1"],
    indicators: ["SMA 10", "SMA 30", "SMA 100"],
    entryConditions: [
      "SMA10 crosses above SMA30 while price is above SMA100 (BUY)",
      "SMA10 crosses below SMA30 while price is below SMA100 (SELL)",
    ],
    exitConditions: ["Opposite crossover", "Stop-loss or take-profit reached"],
    stopLossRules: ["Stop-loss at 2x ATR(14) from entry"],
    takeProfitRules: ["Take-profit at 3x ATR(14) (1.5:1 reward-to-risk)"],
    riskLevel: "MEDIUM",
    defaultConfig: { fastSma: 10, slowSma: 30, baselineSma: 100, atrStopMult: 2, atrTargetMult: 3 },
  },
  {
    id: "rsi-reversal",
    name: "RSI Reversal Strategy",
    tagline: "Mean-reversion entries at overbought and oversold extremes",
    description:
      "Waits for RSI to reach exhaustion zones and enters against the stretch once RSI turns back. Best on range-bound synthetic indices where mean reversion dominates.",
    methodology:
      "RSI(14) exhaustion plus reversal-candle confirmation. Exits at the mean (SMA20) or at a fixed reward multiple.",
    marketConditions: ["Ranging markets", "Overextended moves"],
    instruments: ["R_10", "R_25", "R_50", "R_75", "1HZ75V"],
    timeframes: ["M5", "M15", "M30", "H1"],
    indicators: ["RSI 14", "SMA 20", "ATR 14"],
    entryConditions: [
      "RSI(14) drops below 30 then closes back above 30 (BUY)",
      "RSI(14) rises above 70 then closes back below 70 (SELL)",
      "Confirmation candle closes in the reversal direction",
    ],
    exitConditions: ["Price reverts to SMA20", "RSI reaches the opposite extreme", "Stop or target hit"],
    stopLossRules: ["Stop-loss at 2x ATR(14) beyond the extreme candle"],
    takeProfitRules: ["Take-profit at SMA20 mean or 2x ATR(14), whichever is closer"],
    riskLevel: "MEDIUM",
    defaultConfig: { rsiPeriod: 14, oversold: 30, overbought: 70, atrStopMult: 2, atrTargetMult: 2 },
  },
  {
    id: "macd-momentum",
    name: "MACD Momentum Strategy",
    tagline: "MACD signal-line crossovers with histogram acceleration",
    description:
      "Enters when the MACD line crosses its signal line in the direction of increasing histogram momentum. Filters for histogram acceleration to avoid entering into fading moves.",
    methodology:
      "MACD(12,26,9) crossover with histogram expansion confirmation and zero-line context filter.",
    marketConditions: ["Momentum-driven markets"],
    instruments: ["R_75", "R_100", "R_50", "1HZ100V"],
    timeframes: ["M15", "M30", "H1", "H4"],
    indicators: ["MACD 12/26/9", "EMA 50"],
    entryConditions: [
      "MACD line crosses above signal line with histogram expanding (BUY)",
      "MACD line crosses below signal line with histogram expanding negatively (SELL)",
      "Price on the same side of EMA50 as the intended trade",
    ],
    exitConditions: ["Opposite MACD crossover", "Stop-loss or take-profit hit"],
    stopLossRules: ["Stop-loss at 2x ATR(14) from entry"],
    takeProfitRules: ["Take-profit at 3x ATR(14)"],
    riskLevel: "MEDIUM",
    defaultConfig: { fast: 12, slow: 26, signal: 9, atrStopMult: 2, atrTargetMult: 3 },
  },
  {
    id: "breakout",
    name: "Breakout Trading Strategy",
    tagline: "Trade expansions out of consolidation ranges",
    description:
      "Detects consolidation ranges (Donchian channels) and enters when price closes decisively beyond the range boundary, targeting continuation with volatility-scaled stops.",
    methodology:
      "20-period Donchian channel breakout with a 1x ATR buffer requirement and volume-less momentum confirmation via range expansion.",
    marketConditions: ["Compression followed by expansion", "High volatility regimes"],
    instruments: ["R_75", "R_100", "R_25", "BOOM500", "CRASH500"],
    timeframes: ["M15", "M30", "H1", "H4"],
    indicators: ["Donchian 20", "ATR 14"],
    entryConditions: [
      "Close above the 20-period high plus 0.25x ATR (BUY)",
      "Close below the 20-period low minus 0.25x ATR (SELL)",
      "Breakout candle range larger than the 10-period average range",
    ],
    exitConditions: ["Price closes back inside the channel", "Stop or target hit"],
    stopLossRules: ["Stop-loss at the opposite side of the breakout candle or 2x ATR, whichever is wider"],
    takeProfitRules: ["Take-profit at 2.5x ATR(14)"],
    riskLevel: "HIGH",
    defaultConfig: { channelPeriod: 20, atrPeriod: 14, bufferMult: 0.25, atrStopMult: 2, atrTargetMult: 2.5 },
  },
  {
    id: "support-resistance",
    name: "Support and Resistance Strategy",
    tagline: "Bounce and break trades at validated swing levels",
    description:
      "Maps recent swing highs and lows into support/resistance zones and trades bounces off validated levels, with breakout handling when levels fail decisively.",
    methodology:
      "Pivot-style swing detection over a 30-candle window with a proximity threshold of 0.3x ATR. Bounce trades at levels; break trades when a close exceeds the level by 0.5x ATR.",
    marketConditions: ["Range-bound markets", "Level-rich structure"],
    instruments: ["R_75", "R_100", "R_50", "1HZ75V", "1HZ100V"],
    timeframes: ["M30", "H1", "H4", "D1"],
    indicators: ["Swing pivots", "ATR 14"],
    entryConditions: [
      "Price approaches a validated support level within 0.3x ATR and prints a bullish rejection candle (BUY)",
      "Price approaches a validated resistance level within 0.3x ATR and prints a bearish rejection candle (SELL)",
      "Decisive close beyond a level by 0.5x ATR switches to breakout mode in that direction",
    ],
    exitConditions: ["Price reaches the next swing level", "Level fails and price closes through against the trade"],
    stopLossRules: ["Stop-loss 1x ATR beyond the tested level"],
    takeProfitRules: ["Take-profit at the next swing level in the trade direction"],
    riskLevel: "MEDIUM",
    defaultConfig: { lookback: 30, proximityMult: 0.3, breakMult: 0.5, atrStopMult: 1 },
  },
  {
    id: "smart-money",
    name: "Smart Money Concepts Strategy",
    tagline: "Structure shifts, liquidity sweeps and displacement entries",
    description:
      "A simplified institutional-models playbook: detects swing structure, waits for a liquidity sweep of a prior swing, then enters on displacement (strong-bodied candle) in the new structure direction with stops beyond the sweep.",
    methodology:
      "Swing-structure mapping (higher highs/lower lows), liquidity sweep detection, displacement candle confirmation, entry at the close of displacement.",
    marketConditions: ["Trending markets with liquidity events"],
    instruments: ["R_75", "R_100", "1HZ75V", "1HZ100V", "BOOM500"],
    timeframes: ["M15", "M30", "H1", "H4"],
    indicators: ["Swing structure", "Displacement filter", "ATR 14"],
    entryConditions: [
      "Prior swing high or low is swept (wick beyond the swing but close back inside)",
      "A displacement candle closes in the opposite direction of the sweep with body >= 70% of range",
      "Structure has shifted in the displacement direction",
    ],
    exitConditions: ["Opposite structure sweep", "Stop or target hit"],
    stopLossRules: ["Stop-loss beyond the sweep wick plus 0.2x ATR"],
    takeProfitRules: ["Take-profit at 3x ATR(14) targeting the next liquidity pool"],
    riskLevel: "HIGH",
    defaultConfig: { swingLookback: 5, bodyRatio: 0.7, atrStopBuffer: 0.2, atrTargetMult: 3 },
  },
  {
    id: "price-action",
    name: "Price Action Strategy",
    tagline: "Pin bars and engulfing patterns at key locations",
    description:
      "A disciplined candlestick-reading system: pin bars and engulfing patterns are only valid when they appear after an extended move (exhaustion) and align with the short-term EMA slope.",
    methodology:
      "Candlestick pattern detection (pin bar, bullish/bearish engulfing) with exhaustion filter (3+ consecutive candles in prior direction) and EMA9 slope alignment.",
    marketConditions: ["Exhaustion points", "Clear rejection wicks"],
    instruments: ["R_75", "R_100", "R_50", "R_25", "1HZ75V"],
    timeframes: ["M15", "M30", "H1", "H4"],
    indicators: ["Candlestick patterns", "EMA 9", "ATR 14"],
    entryConditions: [
      "Valid pin bar with wick >= 2x body in the rejection direction",
      "Bullish or bearish engulfing candle after a 3-candle directional run",
      "EMA9 slope agrees with the intended trade direction",
    ],
    exitConditions: ["Opposite pattern forms", "Stop or target hit"],
    stopLossRules: ["Stop-loss beyond the pattern's extreme wick plus 0.2x ATR"],
    takeProfitRules: ["Take-profit at 2x ATR(14)"],
    riskLevel: "MEDIUM",
    defaultConfig: { wickBodyRatio: 2, exhaustionCandles: 3, atrStopBuffer: 0.2, atrTargetMult: 2 },
  },
  {
    id: "custom-ai",
    name: "Custom AI Strategy",
    tagline: "Euaggelion AI confluence engine - multi-indicator voting",
    description:
      "A weighted confluence model in which Euaggelion AI combines trend (EMA), momentum (RSI, MACD), volatility (Bollinger) and structure (swing levels) into a single vote. Trades require a minimum confluence score so the AI can explain exactly why each trade was taken.",
    methodology:
      "Weighted multi-indicator vote: EMA structure (30%), MACD momentum (25%), RSI condition (20%), Bollinger position (15%), swing-level context (10%). Entries require the configured minimum score out of 100.",
    marketConditions: ["Adaptive - selects only high-confluence setups"],
    instruments: ["R_75", "R_100", "R_50", "R_25", "1HZ75V", "1HZ100V", "BOOM500", "CRASH500"],
    timeframes: ["M5", "M15", "M30", "H1", "H4"],
    indicators: ["EMA 20/50", "MACD", "RSI 14", "Bollinger 20/2", "Swing levels"],
    entryConditions: [
      "Confluence score of at least the configured threshold (default 70/100) in one direction",
      "At least 3 of 5 components agree",
      "No contradicting higher-timeframe structure signal",
    ],
    exitConditions: ["Confluence score flips against the position", "Stop or target hit"],
    stopLossRules: ["Stop-loss at 2x ATR(14) from entry"],
    takeProfitRules: ["Take-profit at 2.5x ATR(14)"],
    riskLevel: "ADAPTIVE",
    defaultConfig: { minScore: 70, atrStopMult: 2, atrTargetMult: 2.5 },
  },
];

export const STRATEGY_MAP = new Map(STRATEGIES.map((s) => [s.id, s]));
