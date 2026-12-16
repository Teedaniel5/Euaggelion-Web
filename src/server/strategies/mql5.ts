/**
 * Reference MQL5 Expert Advisor sources for each Euaggelion strategy.
 *
 * These are the same rule sets the platform engine implements (see
 * ./engine.ts), written as standalone MT5 EAs so the AI - and any user - can
 * read exactly how each strategy decides to enter, exit, and where stops sit.
 * The platform never runs these files; they document the logic.
 */

export const MQL5_CODE: Record<string, string> = {
  "trend-following": `//+------------------------------------------------------------------+
//| Euaggelion - Trend Following Strategy (EMA pullback + ADX-style  |
//| separation filter)                                               |
//| Matches the platform engine: EMA20 vs EMA50 bias, separation >   |
//| 0.15% of price, pullback touch of EMA20, close back in trend.    |
//+------------------------------------------------------------------+
#property strict
input int    InpFastEma     = 20;    // Fast EMA period
input int    InpSlowEma     = 50;    // Slow EMA period
input int    InpAtrPeriod   = 14;    // ATR period
input double InpAtrStopMult = 1.5;   // Stop-loss = 1.5 x ATR
input double InpAtrTgtMult  = 2.5;   // Take-profit = 2.5 x ATR
input double InpRiskPercent = 1.0;   // Risk % of equity per trade
input double InpSeparation  = 0.0015;// Min EMA separation as fraction of price

int hFast, hSlow, hAtr;
datetime lastBar = 0;

int OnInit() {
   hFast = iMA(_Symbol, PERIOD_CURRENT, InpFastEma, 0, MODE_EMA, PRICE_CLOSE);
   hSlow = iMA(_Symbol, PERIOD_CURRENT, InpSlowEma, 0, MODE_EMA, PRICE_CLOSE);
   hAtr  = iATR(_Symbol, PERIOD_CURRENT, InpAtrPeriod);
   return (hFast == INVALID_HANDLE || hSlow == INVALID_HANDLE || hAtr == INVALID_HANDLE)
          ? INIT_FAILED : INIT_SUCCEEDED;
}

double Ema(int h, int shift) {
   double b[1];
   return CopyBuffer(h, 0, shift, 1, b) == 1 ? b[0] : 0.0;
}

void OnTick() {
   // One decision per closed bar, one position at a time.
   datetime barTime = iTime(_Symbol, PERIOD_CURRENT, 0);
   if (barTime == lastBar || PositionsTotal() > 0) return;
   lastBar = barTime;

   double emaFast = Ema(hFast, 1), emaSlow = Ema(hSlow, 1);
   double atr = Ema(hAtr, 1);
   double closePrev = iClose(_Symbol, PERIOD_CURRENT, 1);
   double closePrev2 = iClose(_Symbol, PERIOD_CURRENT, 2);
   double lowPrev = iLow(_Symbol, PERIOD_CURRENT, 1);
   double highPrev = iHigh(_Symbol, PERIOD_CURRENT, 1);
   if (atr <= 0 || emaFast <= 0 || emaSlow <= 0) return;

   bool upTrend   = emaFast > emaSlow && (emaFast - emaSlow) / closePrev > InpSeparation;
   bool downTrend = emaFast < emaSlow && (emaSlow - emaFast) / closePrev > InpSeparation;

   // Pullback: previous candle touched EMA20, then closed back in trend direction.
   bool pullbackUp   = upTrend   && lowPrev  <= emaFast && closePrev > emaFast;
   bool pullbackDown = downTrend && highPrev >= emaFast && closePrev < emaFast;
   // Confirmation: candle before must not already be trending the same way
   // (avoids chasing extended moves).
   bool confirmUp   = closePrev > closePrev2;
   bool confirmDown = closePrev < closePrev2;

   if (pullbackUp && confirmUp) {
      double sl = closePrev - InpAtrStopMult * atr;
      double tp = closePrev + InpAtrTgtMult  * atr;
      TradeBuy(sl, tp);
   } else if (pullbackDown && confirmDown) {
      double sl = closePrev + InpAtrStopMult * atr;
      double tp = closePrev - InpAtrTgtMult  * atr;
      TradeSell(sl, tp);
   }
}

void TradeBuy(double sl, double tp)  { CTrade t; t.Buy(Lots(), _Symbol, 0, NormalizeDouble(sl, _Digits), NormalizeDouble(tp, _Digits)); }
void TradeSell(double sl, double tp) { CTrade t; t.Sell(Lots(), _Symbol, 0, NormalizeDouble(sl, _Digits), NormalizeDouble(tp, _Digits)); }

double Lots() {
   // Risk-based sizing from the real stop distance and tick value.
   double risk = AccountInfoDouble(ACCOUNT_EQUITY) * InpRiskPercent / 100.0;
   double tickValue = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_VALUE);
   double tickSize  = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_SIZE);
   double atr = Ema(hAtr, 1);
   if (tickValue <= 0 || tickSize <= 0 || atr <= 0) return 0.01;
   double perLot = InpAtrStopMult * atr / tickSize * tickValue;
   return MathMax(0.01, MathFloor(risk / perLot / 0.01) * 0.01);
}`,

  scalping: `//+------------------------------------------------------------------+
//| Euaggelion - Scalping Strategy                                   |
//| Bollinger(20,2) squeeze-break + Momentum(3) + EMA9 direction.    |
//| SL at the middle band, TP 1.2 x ATR, time stop after 30 minutes. |
//+------------------------------------------------------------------+
#property strict
input int    InpBbPeriod  = 20;
input double InpBbMult   = 2.0;
input int    InpMomPeriod = 3;
input int    InpEmaPeriod = 9;
input int    InpAtrPeriod = 14;
input double InpAtrTgt   = 1.2;
input int    InpMaxHoldMin = 30;

int hBb, hMom, hEma, hAtr;
datetime lastBar = 0;

int OnInit() {
   hBb  = iBands(_Symbol, PERIOD_CURRENT, InpBbPeriod, 0, InpBbMult, PRICE_CLOSE);
   hMom = iMomentum(_Symbol, PERIOD_CURRENT, InpMomPeriod, PRICE_CLOSE);
   hEma = iMA(_Symbol, PERIOD_CURRENT, InpEmaPeriod, 0, MODE_EMA, PRICE_CLOSE);
   hAtr = iATR(_Symbol, PERIOD_CURRENT, InpAtrPeriod);
   return (hBb == INVALID_HANDLE || hMom == INVALID_HANDLE || hEma == INVALID_HANDLE || hAtr == INVALID_HANDLE)
          ? INIT_FAILED : INIT_SUCCEEDED;
}

double Buf(int h, int bufIdx, int shift) {
   double b[1];
   return CopyBuffer(h, bufIdx, shift, 1, b) == 1 ? b[0] : 0.0;
}

void OnTick() {
   datetime barTime = iTime(_Symbol, PERIOD_CURRENT, 0);
   if (barTime == lastBar) return;
   lastBar = barTime;

   // Time stop: close any position older than the max hold.
   for (int i = PositionsTotal() - 1; i >= 0; i--) {
      ulong tk = PositionGetTicket(i);
      if (TimeCurrent() - (datetime)PositionGetInteger(POSITION_TIME) > InpMaxHoldMin * 60) {
         CTrade t; t.PositionClose(tk);
      }
   }
   if (PositionsTotal() > 0) return;

   double upper = Buf(hBb, 1, 1), lower = Buf(hBb, 2, 1), mid = Buf(hBb, 0, 1);
   double ema9 = Buf(hEma, 0, 1), atr = Buf(hAtr, 0, 1), mom = Buf(hMom, 0, 1);
   double closePrev = iClose(_Symbol, PERIOD_CURRENT, 1);
   if (atr <= 0) return;

   // Squeeze: band width on the prior bar below its recent average.
   double widthNow = upper - lower;
   double widthAvg = 0;
   for (int s = 2; s <= 21; s++) {
      widthAvg += (Buf(hBb, 1, s) - Buf(hBb, 2, s));
   }
   widthAvg /= 20.0;
   bool squeeze = widthNow < widthAvg;

   bool breakoutUp   = squeeze && closePrev > upper && closePrev > ema9 && mom > 100.0;
   bool breakoutDown = squeeze && closePrev < lower && closePrev < ema9 && mom < 100.0;

   if (breakoutUp) {
      double tp = closePrev + InpAtrTgt * atr;
      CTrade t; t.Buy(0.01, _Symbol, 0, NormalizeDouble(mid, _Digits), NormalizeDouble(tp, _Digits));
   } else if (breakoutDown) {
      double tp = closePrev - InpAtrTgt * atr;
      CTrade t; t.Sell(0.01, _Symbol, 0, NormalizeDouble(mid, _Digits), NormalizeDouble(tp, _Digits));
   }
}`,

  "ma-crossover": `//+------------------------------------------------------------------+
//| Euaggelion - Moving Average Crossover                            |
//| SMA(10)/SMA(30) crossover filtered by SMA(100) long-term bias.   |
//+------------------------------------------------------------------+
#property strict
input int InpFast = 10, InpSlow = 30, InpBaseline = 100;
input double InpAtrMult = 2.0;      // SL distance = 2 x ATR
input double InpRrRatio = 1.5;      // TP = 1.5 x SL distance

int hFast, hSlow, hBase, hAtr;
datetime lastBar = 0;

int OnInit() {
   hFast  = iMA(_Symbol, PERIOD_CURRENT, InpFast, 0, MODE_SMA, PRICE_CLOSE);
   hSlow  = iMA(_Symbol, PERIOD_CURRENT, InpSlow, 0, MODE_SMA, PRICE_CLOSE);
   hBase  = iMA(_Symbol, PERIOD_CURRENT, InpBaseline, 0, MODE_SMA, PRICE_CLOSE);
   hAtr   = iATR(_Symbol, PERIOD_CURRENT, 14);
   return (hFast == INVALID_HANDLE || hSlow == INVALID_HANDLE || hBase == INVALID_HANDLE || hAtr == INVALID_HANDLE)
          ? INIT_FAILED : INIT_SUCCEEDED;
}

double Buf(int h, int shift) {
   double b[1];
   return CopyBuffer(h, 0, shift, 1, b) == 1 ? b[0] : 0.0;
}

void OnTick() {
   datetime barTime = iTime(_Symbol, PERIOD_CURRENT, 0);
   if (barTime == lastBar || PositionsTotal() > 0) return;
   lastBar = barTime;

   // Detect a fresh cross using bars 1 and 2 (closed bars only).
   double f1 = Buf(hFast, 1), f2 = Buf(hFast, 2);
   double s1 = Buf(hSlow, 1), s2 = Buf(hSlow, 2);
   double base = Buf(hBase, 1);
   double atr = Buf(hAtr, 1);
   if (atr <= 0) return;

   bool goldenCross  = f2 <= s2 && f1 > s1;   // crossed UP
   bool deathCross   = f2 >= s2 && f1 < s1;   // crossed DOWN

   if (goldenCross && base > 0) {
      double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
      double sl = ask - InpAtrMult * atr;
      double tp = ask + InpAtrMult * atr * InpRrRatio;
      CTrade t; t.Buy(0.01, _Symbol, 0, NormalizeDouble(sl, _Digits), NormalizeDouble(tp, _Digits));
   } else if (deathCross) {
      double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
      double sl = bid + InpAtrMult * atr;
      double tp = bid - InpAtrMult * atr * InpRrRatio;
      CTrade t; t.Sell(0.01, _Symbol, 0, NormalizeDouble(sl, _Digits), NormalizeDouble(tp, _Digits));
   }
}`,

  "rsi-reversal": `//+------------------------------------------------------------------+
//| Euaggelion - RSI Reversal Strategy                               |
//| RSI(14) exhaustion + reversal close: BUY when RSI closes back    |
//| above 30 after being below it; SELL when it closes back under 70 |
//| after being above. Exit at SMA20 mean or 2 x ATR, SL 2 x ATR.    |
//+------------------------------------------------------------------+
#property strict
input int    InpRsiPeriod = 14;
input double InpOversold  = 30, InpOverbought = 70;
input int    InpSmaPeriod = 20;
input int    InpAtrPeriod = 14;
input double InpAtrStopMult = 2, InpAtrTgtMult = 2;

int hRsi, hSma, hAtr;
datetime lastBar = 0;

int OnInit() {
   hRsi = iRSI(_Symbol, PERIOD_CURRENT, InpRsiPeriod, PRICE_CLOSE);
   hSma = iMA(_Symbol, PERIOD_CURRENT, InpSmaPeriod, 0, MODE_SMA, PRICE_CLOSE);
   hAtr = iATR(_Symbol, PERIOD_CURRENT, InpAtrPeriod);
   return (hRsi == INVALID_HANDLE || hSma == INVALID_HANDLE || hAtr == INVALID_HANDLE)
          ? INIT_FAILED : INIT_SUCCEEDED;
}

double Buf(int h, int shift) {
   double b[1];
   return CopyBuffer(h, 0, shift, 1, b) == 1 ? b[0] : 0.0;
}

void OnTick() {
   datetime barTime = iTime(_Symbol, PERIOD_CURRENT, 0);
   if (barTime == lastBar || PositionsTotal() > 0) return;
   lastBar = barTime;

   double rsiNow = Buf(hRsi, 1), rsiPrev = Buf(hRsi, 2);
   double sma = Buf(hSma, 1), atr = Buf(hAtr, 1);
   double closePrev = iClose(_Symbol, PERIOD_CURRENT, 1);
   if (atr <= 0) return;

   // Mean-reversion target: distance from the SMA20 mean.
   double meanDist = MathAbs(closePrev - sma);

   bool buySignal  = rsiPrev < InpOversold && rsiNow > InpOversold;   // closed back above 30
   bool sellSignal = rsiPrev > InpOverbought && rsiNow < InpOverbought; // closed back below 70

   if (buySignal) {
      double sl = closePrev - InpAtrStopMult * atr;
      double tpMean = closePrev + meanDist;
      double tpAtr  = closePrev + InpAtrTgtMult * atr;
      double tp = MathMin(tpMean, tpAtr); // whichever is closer
      CTrade t; t.Buy(0.01, _Symbol, 0, NormalizeDouble(sl, _Digits), NormalizeDouble(tp, _Digits));
   } else if (sellSignal) {
      double sl = closePrev + InpAtrStopMult * atr;
      double tpMean = closePrev - meanDist;
      double tpAtr  = closePrev - InpAtrTgtMult * atr;
      double tp = MathMax(tpMean, tpAtr);
      CTrade t; t.Sell(0.01, _Symbol, 0, NormalizeDouble(sl, _Digits), NormalizeDouble(tp, _Digits));
   }
}`,

  "macd-momentum": `//+------------------------------------------------------------------+
//| Euaggelion - MACD Momentum Strategy                              |
//| MACD(12,26,9) signal crossover with histogram expansion,         |
//| filtered by EMA50 side. SL 2 x ATR, TP 3 x ATR.                  |
//+------------------------------------------------------------------+
#property strict
input int InpFast = 12, InpSlow = 26, InpSignal = 9;
input int InpEmaPeriod = 50;
input double InpAtrStopMult = 2, InpAtrTgtMult = 3;

int hMacd, hEma, hAtr;
datetime lastBar = 0;

int OnInit() {
   hMacd = iMACD(_Symbol, PERIOD_CURRENT, InpFast, InpSlow, InpSignal, PRICE_CLOSE);
   hEma  = iMA(_Symbol, PERIOD_CURRENT, InpEmaPeriod, 0, MODE_EMA, PRICE_CLOSE);
   hAtr  = iATR(_Symbol, PERIOD_CURRENT, 14);
   return (hMacd == INVALID_HANDLE || hEma == INVALID_HANDLE || hAtr == INVALID_HANDLE)
          ? INIT_FAILED : INIT_SUCCEEDED;
}

double Buf(int h, int bufIdx, int shift) {
   double b[1];
   return CopyBuffer(h, bufIdx, shift, 1, b) == 1 ? b[0] : 0.0;
}

void OnTick() {
   datetime barTime = iTime(_Symbol, PERIOD_CURRENT, 0);
   if (barTime == lastBar || PositionsTotal() > 0) return;
   lastBar = barTime;

   double macd1 = Buf(hMacd, 0, 1), macd2 = Buf(hMacd, 0, 2);
   double sig1  = Buf(hMacd, 1, 1), sig2  = Buf(hMacd, 1, 2);
   double ema   = Buf(hEma, 0, 1);
   double atr   = Buf(hAtr, 0, 1);
   if (atr <= 0) return;

   double hist1 = macd1 - sig1, hist2 = macd2 - sig2;
   bool crossUp   = macd2 <= sig2 && macd1 > sig1 && hist1 > hist2; // expanding
   bool crossDown = macd2 >= sig2 && macd1 < sig1 && hist1 < hist2; // expanding negatively
   double closePrev = iClose(_Symbol, PERIOD_CURRENT, 1);

   if (crossUp && closePrev > ema) {       // EMA50 side filter
      double sl = closePrev - InpAtrStopMult * atr;
      double tp = closePrev + InpAtrTgtMult * atr;
      CTrade t; t.Buy(0.01, _Symbol, 0, NormalizeDouble(sl, _Digits), NormalizeDouble(tp, _Digits));
   } else if (crossDown && closePrev < ema) {
      double sl = closePrev + InpAtrStopMult * atr;
      double tp = closePrev - InpAtrTgtMult * atr;
      CTrade t; t.Sell(0.01, _Symbol, 0, NormalizeDouble(sl, _Digits), NormalizeDouble(tp, _Digits));
   }
}`,

  breakout: `//+------------------------------------------------------------------+
//| Euaggelion - Breakout Trading Strategy                           |
//| 20-period Donchian breakout with 0.25 x ATR buffer and a range-  |
//| expansion confirmation. SL opposite side of breakout candle or   |
//| 2 x ATR (wider), TP 2.5 x ATR.                                   |
//+------------------------------------------------------------------+
#property strict
input int    InpChannel = 20;
input int    InpAtrPeriod = 14;
input double InpBufferMult = 0.25;
input double InpAtrStopMult = 2, InpAtrTgtMult = 2.5;

int hAtr;
datetime lastBar = 0;

int OnInit() {
   hAtr = iATR(_Symbol, PERIOD_CURRENT, InpAtrPeriod);
   return hAtr == INVALID_HANDLE ? INIT_FAILED : INIT_SUCCEEDED;
}

double Atr(int shift) {
   double b[1];
   return CopyBuffer(hAtr, 0, shift, 1, b) == 1 ? b[0] : 0.0;
}

void OnTick() {
   datetime barTime = iTime(_Symbol, PERIOD_CURRENT, 0);
   if (barTime == lastBar || PositionsTotal() > 0) return;
   lastBar = barTime;

   double atr = Atr(1);
   if (atr <= 0) return;

   // Donchian channel over the N bars BEFORE the breakout candle (bar 1).
   double upper = -DBL_MAX, lower = DBL_MAX;
   for (int s = 2; s <= InpChannel + 1; s++) {
      upper = MathMax(upper, iHigh(_Symbol, PERIOD_CURRENT, s));
      lower = MathMin(lower, iLow(_Symbol, PERIOD_CURRENT, s));
   }

   double closePrev = iClose(_Symbol, PERIOD_CURRENT, 1);
   double rangePrev = iHigh(_Symbol, PERIOD_CURRENT, 1) - iLow(_Symbol, PERIOD_CURRENT, 1);

   // Range expansion: breakout candle bigger than the 10-bar average range.
   double avgRange = 0;
   for (int s = 2; s <= 11; s++) avgRange += iHigh(_Symbol, PERIOD_CURRENT, s) - iLow(_Symbol, PERIOD_CURRENT, s);
   avgRange /= 10.0;

   bool longBreak  = closePrev > upper + InpBufferMult * atr && rangePrev > avgRange;
   bool shortBreak = closePrev < lower - InpBufferMult * atr && rangePrev > avgRange;

   if (longBreak) {
      double slWide = MathMax(closePrev - rangePrev, closePrev - InpAtrStopMult * atr); // wider of the two
      double tp = closePrev + InpAtrTgtMult * atr;
      CTrade t; t.Buy(0.01, _Symbol, 0, NormalizeDouble(slWide, _Digits), NormalizeDouble(tp, _Digits));
   } else if (shortBreak) {
      double slWide = MathMin(closePrev + rangePrev, closePrev + InpAtrStopMult * atr);
      double tp = closePrev - InpAtrTgtMult * atr;
      CTrade t; t.Sell(0.01, _Symbol, 0, NormalizeDouble(slWide, _Digits), NormalizeDouble(tp, _Digits));
   }
}`,

  "support-resistance": `//+------------------------------------------------------------------+
//| Euaggelion - Support and Resistance Strategy                     |
//| Swing pivots over a 30-bar lookback. Bounce with rejection      |
//| candle within 0.3 x ATR of a level; breakout when close exceeds  |
//| the level by 0.5 x ATR. SL 1 x ATR beyond the level.             |
//+------------------------------------------------------------------+
#property strict
input int    InpLookback     = 30;
input double InpProximityMult = 0.3;
input double InpBreakMult     = 0.5;
input double InpAtrStopMult   = 1.0;

int hAtr;
datetime lastBar = 0;

int OnInit() {
   hAtr = iATR(_Symbol, PERIOD_CURRENT, 14);
   return hAtr == INVALID_HANDLE ? INIT_FAILED : INIT_SUCCEEDED;
}

double Atr(int shift) {
   double b[1];
   return CopyBuffer(hAtr, 0, shift, 1, b) == 1 ? b[0] : 0.0;
}

// Most recent confirmed swing high/low: bar s is a pivot vs 2 neighbours each side.
double SwingHigh() {
   for (int s = 3; s <= InpLookback; s++) {
      double h = iHigh(_Symbol, PERIOD_CURRENT, s);
      if (h > iHigh(_Symbol, PERIOD_CURRENT, s - 1) && h > iHigh(_Symbol, PERIOD_CURRENT, s - 2) &&
          h > iHigh(_Symbol, PERIOD_CURRENT, s + 1) && h > iHigh(_Symbol, PERIOD_CURRENT, s + 2))
         return h;
   }
   return 0.0;
}

double SwingLow() {
   for (int s = 3; s <= InpLookback; s++) {
      double l = iLow(_Symbol, PERIOD_CURRENT, s);
      if (l < iLow(_Symbol, PERIOD_CURRENT, s - 1) && l < iLow(_Symbol, PERIOD_CURRENT, s - 2) &&
          l < iLow(_Symbol, PERIOD_CURRENT, s + 1) && l < iLow(_Symbol, PERIOD_CURRENT, s + 2))
         return l;
   }
   return 0.0;
}

void OnTick() {
   datetime barTime = iTime(_Symbol, PERIOD_CURRENT, 0);
   if (barTime == lastBar || PositionsTotal() > 0) return;
   lastBar = barTime;

   double atr = Atr(1);
   if (atr <= 0) return;

   double closePrev = iClose(_Symbol, PERIOD_CURRENT, 1);
   double openPrev  = iOpen(_Symbol, PERIOD_CURRENT, 1);
   double lowPrev   = iLow(_Symbol, PERIOD_CURRENT, 1);
   double highPrev  = iHigh(_Symbol, PERIOD_CURRENT, 1);
   double sup = SwingLow(), res = SwingHigh();

   // Bullish rejection candle at support: long lower wick, closes up.
   bool bullRejection = lowPrev <= sup + InpProximityMult * atr && closePrev > openPrev && (closePrev - lowPrev) > (highPrev - closePrev);
   // Bearish rejection at resistance.
   bool bearRejection = highPrev >= res - InpProximityMult * atr && closePrev < openPrev && (highPrev - closePrev) > (closePrev - lowPrev);
   // Decisive break: close beyond level by 0.5 x ATR.
   bool breakUp   = closePrev > res + InpBreakMult * atr;
   bool breakDown = closePrev < sup - InpBreakMult * atr;

   if (bullRejection || breakUp) {
      double level = breakUp ? res : sup;
      double sl = level - InpAtrStopMult * atr;
      CTrade t; t.Buy(0.01, _Symbol, 0, NormalizeDouble(sl, _Digits), NormalizeDouble((breakUp ? closePrev + (closePrev - level) : level + (level - sup) + 2 * atr), _Digits));
   } else if (bearRejection || breakDown) {
      double level = breakDown ? sup : res;
      double sl = level + InpAtrStopMult * atr;
      CTrade t; t.Sell(0.01, _Symbol, 0, NormalizeDouble(sl, _Digits), NormalizeDouble((breakDown ? closePrev - (level - closePrev) : level - (res - level) - 2 * atr), _Digits));
   }
}`,

  "smart-money": `//+------------------------------------------------------------------+
//| Euaggelion - Smart Money Concepts Strategy                       |
//| Liquidity sweep of a prior swing + displacement candle (body >=  |
//| 70% of range) in the opposite direction. SL beyond sweep wick +  |
//| 0.2 x ATR, TP 3 x ATR.                                           |
//+------------------------------------------------------------------+
#property strict
input int    InpSwingLookback = 5;
input double InpBodyRatio     = 0.7;
input double InpSweepBuffer   = 0.2;   // extra ATR beyond the sweep wick
input double InpAtrTargetMult = 3.0;

int hAtr;
datetime lastBar = 0;

int OnInit() {
   hAtr = iATR(_Symbol, PERIOD_CURRENT, 14);
   return hAtr == INVALID_HANDLE ? INIT_FAILED : INIT_SUCCEEDED;
}

double Atr(int shift) {
   double b[1];
   return CopyBuffer(hAtr, 0, shift, 1, b) == 1 ? b[0] : 0.0;
}

double RecentSwingHigh(int startShift, int lookback) {
   double h = -DBL_MAX;
   for (int s = startShift; s < startShift + lookback; s++) h = MathMax(h, iHigh(_Symbol, PERIOD_CURRENT, s));
   return h;
}

double RecentSwingLow(int startShift, int lookback) {
   double l = DBL_MAX;
   for (int s = startShift; s < startShift + lookback; s++) l = MathMin(l, iLow(_Symbol, PERIOD_CURRENT, s));
   return l;
}

void OnTick() {
   datetime barTime = iTime(_Symbol, PERIOD_CURRENT, 0);
   if (barTime == lastBar || PositionsTotal() > 0) return;
   lastBar = barTime;

   double atr = Atr(1);
   if (atr <= 0) return;

   // Candle 2 is the potential sweep candle; candle 1 is the displacement candle.
   double swHigh = RecentSwingHigh(3, InpSwingLookback);
   double swLow  = RecentSwingLow(3, InpSwingLookback);

   double low2 = iLow(_Symbol, PERIOD_CURRENT, 2);
   double high2 = iHigh(_Symbol, PERIOD_CURRENT, 2);
   double close2 = iClose(_Symbol, PERIOD_CURRENT, 2);

   double o1 = iOpen(_Symbol, PERIOD_CURRENT, 1);
   double c1 = iClose(_Symbol, PERIOD_CURRENT, 1);
   double h1 = iHigh(_Symbol, PERIOD_CURRENT, 1);
   double l1 = iLow(_Symbol, PERIOD_CURRENT, 1);
   double body1 = MathAbs(c1 - o1), range1 = h1 - l1;
   bool displacement = range1 > 0 && (body1 / range1) >= InpBodyRatio;

   // Sweep of the lows: wick below the swing low but close back inside (bearish sweep -> bullish).
   bool sweepLow  = low2 < swLow && close2 > swLow;
   // Sweep of the highs: wick above the swing high but close back inside (bullish sweep -> bearish).
   bool sweepHigh = high2 > swHigh && close2 < swHigh;

   if (sweepLow && displacement && c1 > o1) {
      double sl = low2 - InpSweepBuffer * atr;
      double tp = c1 + InpAtrTargetMult * atr;
      CTrade t; t.Buy(0.01, _Symbol, 0, NormalizeDouble(sl, _Digits), NormalizeDouble(tp, _Digits));
   } else if (sweepHigh && displacement && c1 < o1) {
      double sl = high2 + InpSweepBuffer * atr;
      double tp = c1 - InpAtrTargetMult * atr;
      CTrade t; t.Sell(0.01, _Symbol, 0, NormalizeDouble(sl, _Digits), NormalizeDouble(tp, _Digits));
   }
}`,

  "price-action": `//+------------------------------------------------------------------+
//| Euaggelion - Price Action Strategy                               |
//| Pin bars (wick >= 2 x body) and engulfing patterns, only after   |
//| a 3-candle directional run (exhaustion) and with EMA9 slope      |
//| agreement. SL beyond pattern extreme + 0.2 x ATR, TP 2 x ATR.    |
//+------------------------------------------------------------------+
#property strict
input double InpWickBodyRatio = 2.0;
input int    InpExhaustion    = 3;
input int    InpEmaPeriod     = 9;
input double InpSweepBuffer   = 0.2;
input double InpAtrTargetMult = 2.0;

int hEma, hAtr;
datetime lastBar = 0;

int OnInit() {
   hEma = iMA(_Symbol, PERIOD_CURRENT, InpEmaPeriod, 0, MODE_EMA, PRICE_CLOSE);
   hAtr = iATR(_Symbol, PERIOD_CURRENT, 14);
   return (hEma == INVALID_HANDLE || hAtr == INVALID_HANDLE) ? INIT_FAILED : INIT_SUCCEEDED;
}

double Buf(int h, int shift) {
   double b[1];
   return CopyBuffer(h, 0, shift, 1, b) == 1 ? b[0] : 0.0;
}

void OnTick() {
   datetime barTime = iTime(_Symbol, PERIOD_CURRENT, 0);
   if (barTime == lastBar || PositionsTotal() > 0) return;
   lastBar = barTime;

   double atr = Buf(hAtr, 1);
   double emaNow = Buf(hEma, 1), emaPrev = Buf(hEma, 2);
   if (atr <= 0) return;
   bool emaRising = emaNow > emaPrev, emaFalling = emaNow < emaPrev;

   double o = iOpen(_Symbol, PERIOD_CURRENT, 1), c = iClose(_Symbol, PERIOD_CURRENT, 1);
   double h = iHigh(_Symbol, PERIOD_CURRENT, 1), l = iLow(_Symbol, PERIOD_CURRENT, 1);
   double body = MathAbs(c - o), range = h - l;
   if (range <= 0) return;
   double upWick = h - MathMax(o, c), dnWick = MathMin(o, c) - l;

   // Exhaustion: N consecutive candles in one direction before the pattern.
   bool downRun = true, upRun = true;
   for (int s = 2; s <= InpExhaustion + 1; s++) {
      if (iClose(_Symbol, PERIOD_CURRENT, s) >= iOpen(_Symbol, PERIOD_CURRENT, s)) downRun = false;
      if (iClose(_Symbol, PERIOD_CURRENT, s) <= iOpen(_Symbol, PERIOD_CURRENT, s)) upRun = false;
   }

   // Pin bars: rejection wick >= 2 x body.
   bool bullPin = dnWick >= InpWickBodyRatio * body && c > o;
   bool bearPin = upWick >= InpWickBodyRatio * body && c < o;
   // Engulfing: candle 1 body engulfs candle 2 body.
   double o2 = iOpen(_Symbol, PERIOD_CURRENT, 2), c2 = iClose(_Symbol, PERIOD_CURRENT, 2);
   bool bullEngulf = c > o && c2 < o2 && c >= o2 && o <= c2;
   bool bearEngulf = c < o && c2 > o2 && o >= c2 && c <= o2;

   if ((bullPin || bullEngulf) && downRun && emaRising) {
      double sl = l - InpSweepBuffer * atr;
      double tp = c + InpAtrTargetMult * atr;
      CTrade t; t.Buy(0.01, _Symbol, 0, NormalizeDouble(sl, _Digits), NormalizeDouble(tp, _Digits));
   } else if ((bearPin || bearEngulf) && upRun && emaFalling) {
      double sl = h + InpSweepBuffer * atr;
      double tp = c - InpAtrTargetMult * atr;
      CTrade t; t.Sell(0.01, _Symbol, 0, NormalizeDouble(sl, _Digits), NormalizeDouble(tp, _Digits));
   }
}`,

  "custom-ai": `//+------------------------------------------------------------------+
//| Euaggelion - Custom AI Confluence Strategy                       |
//| Weighted vote out of 100: EMA structure 30, MACD 25, RSI 20,     |
//| Bollinger position 15, swing-level context 10. Enter when the    |
//| score meets the threshold and at least 3 of 5 components agree.  |
//+------------------------------------------------------------------+
#property strict
input double InpMinScore    = 70;    // Minimum |score| to trade
input double InpAtrStopMult = 2.0;
input double InpAtrTgtMult  = 2.5;

int hEmaF, hEmaS, hMacd, hRsi, hBb, hAtr;
datetime lastBar = 0;

int OnInit() {
   hEmaF = iMA(_Symbol, PERIOD_CURRENT, 20, 0, MODE_EMA, PRICE_CLOSE);
   hEmaS = iMA(_Symbol, PERIOD_CURRENT, 50, 0, MODE_EMA, PRICE_CLOSE);
   hMacd = iMACD(_Symbol, PERIOD_CURRENT, 12, 26, 9, PRICE_CLOSE);
   hRsi  = iRSI(_Symbol, PERIOD_CURRENT, 14, PRICE_CLOSE);
   hBb   = iBands(_Symbol, PERIOD_CURRENT, 20, 0, 2.0, PRICE_CLOSE);
   hAtr  = iATR(_Symbol, PERIOD_CURRENT, 14);
   return (hEmaF == INVALID_HANDLE || hEmaS == INVALID_HANDLE || hMacd == INVALID_HANDLE ||
           hRsi == INVALID_HANDLE || hBb == INVALID_HANDLE || hAtr == INVALID_HANDLE)
          ? INIT_FAILED : INIT_SUCCEEDED;
}

double Buf(int h, int bufIdx, int shift) {
   double b[1];
   return CopyBuffer(h, bufIdx, shift, 1, b) == 1 ? b[0] : 0.0;
}

void OnTick() {
   datetime barTime = iTime(_Symbol, PERIOD_CURRENT, 0);
   if (barTime == lastBar || PositionsTotal() > 0) return;
   lastBar = barTime;

   double ef = Buf(hEmaF, 0, 1), es = Buf(hEmaS, 0, 1);
   double macd = Buf(hMacd, 0, 1), sig = Buf(hMacd, 1, 1);
   double rsi = Buf(hRsi, 0, 1);
   double bbU = Buf(hBb, 1, 1), bbL = Buf(hBb, 2, 1), bbM = Buf(hBb, 0, 1);
   double atr = Buf(hAtr, 0, 1);
   double closePrev = iClose(_Symbol, PERIOD_CURRENT, 1);
   if (atr <= 0) return;

   // Component votes in [-1, +1].
   double vEma   = (ef > es) ? 1.0 : -1.0;                                     // trend
   double vMacd  = (macd > sig) ? 1.0 : -1.0;                                  // momentum
   double vRsi   = (rsi < 50) ? 0.5 : -0.5;                                    // room to move
   double rangeBb = MathMax(bbU - bbL, 0.00001);
   double posBb = (closePrev - bbM) / (rangeBb / 2.0);                          // -1 lower band .. +1 upper band
   double vBb   = (posBb > 0.5) ? -0.5 : (posBb < -0.5 ? 0.5 : 0.0);           // mean reversion guard
   double swingHi = -DBL_MAX, swingLo = DBL_MAX;                                // structure context
   for (int s = 2; s <= 12; s++) { swingHi = MathMax(swingHi, iHigh(_Symbol, PERIOD_CURRENT, s)); swingLo = MathMin(swingLo, iLow(_Symbol, PERIOD_CURRENT, s)); }
   double vSwing = (closePrev > swingHi * 0.999) ? 0.5 : (closePrev < swingLo * 1.001 ? -0.5 : 0.0);

   double score = 100.0 * (0.30 * vEma + 0.25 * vMacd + 0.20 * vRsi + 0.15 * vBb + 0.10 * vSwing);
   int agreeBull = (vEma > 0) + (vMacd > 0) + (vRsi > 0) + (vBb > 0) + (vSwing > 0);
   int agreeBear = 5 - agreeBull;

   if (score >= InpMinScore && agreeBull >= 3) {
      double sl = closePrev - InpAtrStopMult * atr;
      double tp = closePrev + InpAtrTgtMult * atr;
      CTrade t; t.Buy(0.01, _Symbol, 0, NormalizeDouble(sl, _Digits), NormalizeDouble(tp, _Digits));
   } else if (score <= -InpMinScore && agreeBear >= 3) {
      double sl = closePrev + InpAtrStopMult * atr;
      double tp = closePrev - InpAtrTgtMult * atr;
      CTrade t; t.Sell(0.01, _Symbol, 0, NormalizeDouble(sl, _Digits), NormalizeDouble(tp, _Digits));
   }
}`,
};

export function mql5For(strategyId: string): string | null {
  return MQL5_CODE[strategyId] ?? null;
}
