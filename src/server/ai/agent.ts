import { aiConfig } from "../env";
import { prisma } from "../db";
import { audit } from "../audit";
import { STRATEGIES, STRATEGY_MAP } from "../strategies/definitions";
import { ensureRiskSettings } from "../risk";
import { executeApproved, accountSummary, openPositions, closePositions, setRiskLimits, setTradingPause, performanceSummary, switchStrategy, aiStatus, analyzeMarket, findOpportunity, proposeFromSignal, strategyCode, type ToolContext, type ToolResult } from "./tools";

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export type AgentReply = {
  content: string;
  provider: "google" | "mistral" | "deterministic";
  toolCalls: { name: string; ok: boolean }[];
};

const SYSTEM_PROMPT = `You are Euaggelion AI, the trading assistant inside the Euaggelion AI Trading Web platform for Deriv MT5 traders.

Absolute rules:
- Never invent live prices, account balances, signals, or execution results. Only state numbers that tool results give you.
- Always distinguish between: market ANALYSIS, a PROPOSED trade (pending), and an EXECUTED trade (broker-confirmed).
- You cannot override the user's risk limits. If a trade is rejected by the risk engine, explain the rejection honestly.
- Never promise profits or quote win rates as guaranteed. Historical backtests are not predictions.
- Be concise, professional and precise. Use the user's active strategy context when answering.

You have tools for market analysis, opportunity scanning, trade proposals, execution (gated by operating mode), account summaries, positions, closing positions, risk settings, pausing trading, performance summaries, and strategy switching. Use them instead of guessing.`;

function toolDefinitions() {
  const defs: { name: string; description: string; parameters: object }[] = [
    { name: "analyze_market", description: "Evaluate the user's active strategy rules on an instrument/timeframe using live candle data.", parameters: { type: "object", properties: { instrument: { type: "string" }, timeframe: { type: "string" } } } },
    { name: "find_opportunity", description: "Scan instruments with the active strategy for entry conditions being satisfied.", parameters: { type: "object", properties: { instruments: { type: "array", items: { type: "string" } }, timeframe: { type: "string" } } } },
    { name: "propose_trade", description: "Prepare a trade proposal (goes through the deterministic risk engine). Requires direction.", parameters: { type: "object", properties: { instrument: { type: "string" }, direction: { type: "string", enum: ["BUY", "SELL"] }, stopLoss: { type: "number" }, takeProfit: { type: "number" } } } },
    { name: "execute_approved", description: "Execute the latest pending proposal. Only allowed when operating mode is FULLY_AUTOMATIC.", parameters: { type: "object", properties: { proposalId: { type: "string" } } } },
    { name: "account_summary", description: "Fetch verified live balance, equity, margin and floating P/L from the connected account.", parameters: { type: "object", properties: {} } },
    { name: "open_positions", description: "List open positions recorded from executed trades.", parameters: { type: "object", properties: {} } },
    { name: "close_positions", description: "Close all open AI-managed positions.", parameters: { type: "object", properties: {} } },
    { name: "set_risk_limits", description: "Update user risk limits (riskPercentPerTrade, maxDailyLossPercent, maxTradesPerDay, maxSimultaneousPositions, maxLotSize, maxDrawdownPercent, sessionStartHour, sessionEndHour, requireStopLoss, requireTakeProfit).", parameters: { type: "object", properties: { riskPercentPerTrade: { type: "number" }, maxDailyLossPercent: { type: "number" }, maxTradesPerDay: { type: "number" }, maxSimultaneousPositions: { type: "number" }, maxLotSize: { type: "number" }, maxDrawdownPercent: { type: "number" } } } },
    { name: "set_trading_pause", description: "Pause or resume AI trading.", parameters: { type: "object", properties: { paused: { type: "boolean" } } } },
    { name: "performance_summary", description: "Report verified trading performance (win rate, net P/L, daily/weekly/monthly).", parameters: { type: "object", properties: {} } },
    { name: "switch_strategy", description: "Switch the user's active strategy to another activated strategy.", parameters: { type: "object", properties: { strategyId: { type: "string", enum: STRATEGIES.map((s) => s.id) } } } },
    { name: "strategy_code", description: "Return the MQL5 Expert Advisor reference source and rules for a strategy so you can explain exactly how it works. Requires strategyId.", parameters: { type: "object", properties: { strategyId: { type: "string", enum: STRATEGIES.map((s) => s.id) } } } },
    { name: "ai_status", description: "Report the AI's current trading context (strategy, mode, risk, account).", parameters: { type: "object", properties: {} } },
  ];
  return defs.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }));
}

async function runTool(ctx: ToolContext, name: string, args: Record<string, unknown>): Promise<ToolResult> {
  switch (name) {
    case "analyze_market": return analyzeMarket(ctx, args);
    case "find_opportunity": return findOpportunity(ctx, args);
    case "propose_trade": return proposeFromSignal(ctx, args);
    case "execute_approved": return executeApproved(ctx, args);
    case "account_summary": return accountSummary(ctx);
    case "open_positions": return openPositions(ctx);
    case "close_positions": return closePositions(ctx);
    case "set_risk_limits": return setRiskLimits(ctx, args);
    case "set_trading_pause": return setTradingPause(ctx, args);
    case "performance_summary": return performanceSummary(ctx);
    case "switch_strategy": return switchStrategy(ctx, args);
    case "strategy_code": return strategyCode(ctx, args);
    case "ai_status": return aiStatus(ctx);
    default: return { ok: false, data: null, spoken: `Unknown tool ${name}` };
  }
}

async function contextHeader(ctx: ToolContext) {
  const [activation, settings] = await Promise.all([
    prisma.strategyActivation.findFirst({ where: { userId: ctx.userId, active: true }, include: { strategy: true }, orderBy: { updatedAt: "desc" } }),
    ensureRiskSettings(ctx.userId),
  ]);
  const parts = [
    `Active strategy: ${activation?.strategy.name ?? "none"}`,
    `Instruments: ${activation?.instruments.join(", ") ?? "n/a"}`,
    `Timeframe: ${activation?.timeframe ?? "n/a"}`,
    `Operating mode: ${settings.operatingMode}`,
    `Risk/trade: ${settings.riskPercentPerTrade}%`,
    `Trading paused: ${settings.tradingPaused}`,
    `Emergency stop: ${settings.emergencyStop}`,
  ].filter(Boolean);
  return `[Session context] ${parts.join("; ")}`;
}

export async function runAgent(ctx: ToolContext, history: ChatMessage[]): Promise<AgentReply> {
  const toolCalls: { name: string; ok: boolean }[] = [];

  const base = aiConfig();
  if (!base) {
    const last = history.filter((m) => m.role === "user").at(-1)?.content ?? "";
    const reply = await deterministicAgent(ctx, last);
    return { content: reply, provider: "deterministic", toolCalls };
  }
  const ai = { ...base };
  let modelRetried = false;
  // Models already attempted this turn - prevents looping back to an
  // overloaded or retired model.
  const triedModels = new Set<string>([base.model]);
  const nextFallbackModel = (): string | null => {
    if (base.provider !== "google") return null;
    const chain = ["gemini-3.5-flash-lite", "gemini-flash-latest", "gemini-flash-lite-latest", "gemini-2.0-flash"];
    return chain.find((m) => !triedModels.has(m)) ?? null;
  };

  // Sanitize history: newer Gemini models reject requests whose final turn is
  // a model (assistant) turn, and empty assistant messages break some parsers.
  const sanitized = history
    .slice(-8)
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim().length > 0);
  if (!sanitized.length || sanitized[sanitized.length - 1].role !== "user") {
    sanitized.push({ role: "user", content: "Continue." });
  }
  const messages: any[] = [
    { role: "system", content: `${SYSTEM_PROMPT}\n\n${await contextHeader(ctx)}` },
    ...sanitized,
  ];

  let content = "";
  for (let i = 0; i < 4; i++) {
    let res: Response;
    try {
      res = await fetch(ai.url, {
        method: "POST",
        headers: { Authorization: `Bearer ${ai.key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: ai.model,
          messages,
          tools: toolDefinitions(),
          tool_choice: "auto",
          temperature: 0.3,
        }),
        signal: AbortSignal.timeout(25_000),
      });
    } catch (err) {
      // Network timeouts on the LLM call: switch to the next fallback model
      // first (a hung model is a bad model), otherwise retry once.
      if (i === 0) {
        const fallback = nextFallbackModel();
        if (fallback) {
          triedModels.add(fallback);
          await audit({ userId: ctx.userId, category: "AI_COMMAND", action: "llm_timeout_fallback", detail: { from: ai.model, to: fallback } });
          ai.model = fallback;
          continue;
        }
        await new Promise((r) => setTimeout(r, 2000));
        continue;
      }
      content = `The AI provider connection timed out. No trading data was fabricated. Please try again.`;
      await audit({ userId: ctx.userId, category: "AI_COMMAND", action: "llm_error", detail: { status: "timeout" } });
      return { content, provider: ai.provider, toolCalls };
    }
    if (res.status === 429 || res.status === 503) {
      // Provider overload / rate limit: switch to a different Gemini model
      // with a short backoff instead of hammering the same overloaded model.
      const fallback = nextFallbackModel();
      if (fallback) {
        triedModels.add(fallback);
        await audit({ userId: ctx.userId, category: "AI_COMMAND", action: "llm_overload_fallback", detail: { from: ai.model, to: fallback, status: res.status } });
        ai.model = fallback;
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      if (i < 2) {
        await new Promise((r) => setTimeout(r, 3000));
        continue;
      }
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      // Retired-model 404s name BOTH the bad model and the replacement
      // ("This model models/X is no longer available ... use models/Y").
      // Take the LAST model mentioned that differs from the current one.
      const suggestions = [...text.matchAll(/models\/([\w.\-]+)/g)].map((m) => m[1]).reverse();
      const suggestion = res.status === 404 ? suggestions.find((m) => m !== ai.model) : undefined;
      if (suggestion && suggestion !== ai.model && !modelRetried) {
        modelRetried = true;
        triedModels.add(suggestion);
        await audit({ userId: ctx.userId, category: "AI_COMMAND", action: "llm_model_auto_switch", detail: { from: ai.model, to: suggestion } });
        ai.model = suggestion;
        continue;
      }
      content = `The AI provider returned an error (HTTP ${res.status}). No trading data was fabricated. ${text.slice(0, 200)}`;
      await audit({ userId: ctx.userId, category: "AI_COMMAND", action: "llm_error", detail: { status: res.status } });
      return { content, provider: ai.provider, toolCalls };
    }
    const body = await res.json();
    const choice = body.choices?.[0]?.message;
    if (!choice) {
      content = "The AI provider returned an empty response.";
      break;
    }
    if (choice.tool_calls?.length) {
      messages.push(choice);
      for (const call of choice.tool_calls) {
        const name = call.function?.name;
        let args: Record<string, unknown> = {};
        try {
          args = call.function?.arguments ? JSON.parse(call.function.arguments) : {};
        } catch {
          args = {};
        }
        const result = await runTool(ctx, name, args);
        toolCalls.push({ name, ok: result.ok });
        await audit({ userId: ctx.userId, category: "AI_COMMAND", action: `tool:${name}`, detail: { args, ok: result.ok } });
        messages.push({ role: "tool", tool_call_id: call.id ?? `${name}-${i}`, name, content: JSON.stringify({ ok: result.ok, data: result.data }).slice(0, 6000) });
      }
      continue;
    }
    content = choice.content ?? "";
    break;
  }

  if (!content) content = "I could not complete that request. Please try rephrasing.";
  return { content, provider: ai.provider, toolCalls };
}

function matchStrategyId(text: string): string | null {
  const lower = text.toLowerCase();
  for (const s of STRATEGIES) {
    const key = s.name.replace(" Strategy", "").toLowerCase();
    if (lower.includes(s.id) || lower.includes(key)) return s.id;
  }
  if (lower.includes("rsi")) return "rsi-reversal";
  if (lower.includes("macd")) return "macd-momentum";
  if (lower.includes("breakout")) return "breakout";
  if (lower.includes("scalp")) return "scalping";
  if (lower.includes("trend")) return "trend-following";
  if (lower.includes("crossover")) return "ma-crossover";
  if (lower.includes("smart money") || lower.includes("smc")) return "smart-money";
  if (lower.includes("price action")) return "price-action";
  if (lower.includes("support") || lower.includes("resistance")) return "support-resistance";
  if (lower.includes("custom ai") || lower.includes("confluence")) return "custom-ai";
  return null;
}

function matchInstrument(text: string): string | null {
  const lower = text.toLowerCase();
  if (lower.includes("75")) return "R_75";
  if (lower.includes("100")) return "R_100";
  if (lower.includes("50")) return "R_50";
  if (lower.includes("25")) return "R_25";
  if (lower.includes("10") && !lower.includes("100")) return "R_10";
  if (lower.includes("boom")) return "BOOM500";
  if (lower.includes("crash")) return "CRASH500";
  return null;
}

function matchPercent(text: string, keywords: string[]): number | null {
  for (const kw of keywords) {
    const idx = text.indexOf(kw);
    if (idx >= 0) {
      const m = text.slice(idx, idx + 40).match(/(\d+(?:\.\d+)?)\s*%/);
      if (m) return Number(m[1]);
    }
  }
  return null;
}

async function deterministicAgent(ctx: ToolContext, input: string): Promise<string> {
  const lower = input.toLowerCase();
  const notes =
    "\n\n_[Euaggelion AI is running in deterministic command mode because no LLM API key is configured on this deployment. Natural-language reasoning is limited; the same tools and safety rules apply.]_";

  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await runToolForFallback(ctx, name, args);
    await audit({ userId: ctx.userId, category: "AI_COMMAND", action: `tool:${name}`, detail: { args, ok: result.ok, mode: "deterministic" } });
    return result;
  };

  const strategyId = matchStrategyId(lower);

  if (lower.includes("stop opening") || lower.includes("stop trading") || (lower.includes("pause") && lower.includes("trad"))) {
    const r = await call("set_trading_pause", { paused: true });
    return r.spoken + notes;
  }
  if (lower.includes("resume") || lower.includes("start trading again")) {
    const r = await call("set_trading_pause", { paused: false });
    return r.spoken + notes;
  }
  if (lower.includes("close all") && (lower.includes("position") || lower.includes("trade"))) {
    const r = await call("close_positions");
    return r.spoken + notes;
  }
  if (lower.includes("maximum risk") || lower.includes("risk to") || (lower.includes("risk") && lower.includes("%"))) {
    const pct = matchPercent(lower, ["risk", "maximum risk"]);
    if (pct !== null) {
      const r = await call("set_risk_limits", { riskPercentPerTrade: pct });
      return r.spoken + notes;
    }
  }
  if (lower.includes("switch") || (lower.includes("use") && strategyId)) {
    if (strategyId) {
      const r = await call("switch_strategy", { strategyId });
      return r.spoken + notes;
    }
  }
  if (lower.includes("summar") && (lower.includes("performance") || lower.includes("today") || lower.includes("trading"))) {
    const r = await call("performance_summary");
    return r.spoken + notes;
  }
  if (lower.includes("balance") || lower.includes("equity") || lower.includes("account")) {
    const r = await call("account_summary");
    return r.spoken + notes;
  }
  if (lower.includes("position") || lower.includes("open trade")) {
    const r = await call("open_positions");
    return r.spoken + notes;
  }
  if (lower.includes("analyse") || lower.includes("analyze")) {
    const instrument = matchInstrument(lower) ?? undefined;
    const r = await call("analyze_market", instrument ? { instrument } : {});
    if (instrument && r.ok) {
      const data = r.data as any;
      if (data?.signal?.direction && data.signal.direction !== "NONE") {
        const p = await call("propose_trade", { instrument, direction: data.signal.direction });
        return `${r.spoken}\n\n${p.spoken}${notes}`;
      }
    }
    return r.spoken + notes;
  }
  if (lower.includes("opportunity") || lower.includes("buying") || lower.includes("selling") || lower.includes("look for")) {
    const instrument = matchInstrument(lower);
    const r = await call("find_opportunity", instrument ? { instruments: [instrument] } : {});
    if (r.ok) {
      const results = (r.data as any[]).filter((x) => x.direction && x.direction !== "NONE");
      if (results.length) {
        const best = results[0];
        const p = await call("propose_trade", { instrument: best.instrument, direction: best.direction });
        return `${r.spoken}\n\n${p.spoken}${notes}`;
      }
    }
    return r.spoken + notes;
  }
  if (lower.includes("why") && (lower.includes("enter") || lower.includes("trade") || lower.includes("position"))) {
    const trades = await prisma.trade.findMany({ where: { userId: ctx.userId }, orderBy: { openedAt: "desc" }, take: 1, include: { proposal: true } });
    if (trades.length && trades[0].proposal) {
      return `The most recent trade was a ${trades[0].direction} on ${trades[0].instrument}. Reason recorded at proposal time: ${trades[0].proposal.rationale} Execution note: ${trades[0].executionNote ?? "n/a"}.${notes}`;
    }
    return "I have no executed trades to explain yet. When a trade is executed, its full rationale is recorded and I can explain it here." + notes;
  }
  if (lower.includes("status") || lower.includes("context") || lower.includes("what strategy")) {
    const r = await call("ai_status");
    return r.spoken + notes;
  }
  if (lower.includes("buy") || lower.includes("sell")) {
    const direction = lower.includes("buy") ? "BUY" : "SELL";
    const instrument = matchInstrument(lower);
    const r = await call("propose_trade", instrument ? { instrument, direction } : { direction });
    return r.spoken + notes;
  }

  const r = await call("ai_status");
  return (
    `${r.spoken}\n\nI did not recognise a specific trading instruction in deterministic mode. Try commands like:\n` +
    Object.keys(COMMAND_SUGGESTIONS).slice(0, 4).map((k) => `- ${k}`).join("\n") +
    notes
  );
}

async function runToolForFallback(ctx: ToolContext, name: string, args: Record<string, unknown>): Promise<ToolResult> {
  switch (name) {
    case "analyze_market": return analyzeMarket(ctx, args);
    case "find_opportunity": return findOpportunity(ctx, args);
    case "propose_trade": return proposeFromSignal(ctx, args);
    case "account_summary": return accountSummary(ctx);
    case "open_positions": return openPositions(ctx);
    case "close_positions": return closePositions(ctx);
    case "set_risk_limits": return setRiskLimits(ctx, args);
    case "set_trading_pause": return setTradingPause(ctx, args);
    case "performance_summary": return performanceSummary(ctx);
    case "switch_strategy": return switchStrategy(ctx, args);
    case "strategy_code": return strategyCode(ctx, args);
    case "ai_status": return aiStatus(ctx);
    default: return { ok: false, data: null, spoken: "Unsupported command." };
  }
}

export const COMMAND_SUGGESTIONS: Record<string, string> = {
  "Analyse the market": "Euaggelion, analyse the current market using my selected strategy.",
  "Find an opportunity": "Euaggelion, look for a strong buying opportunity on Volatility 75.",
  "Set risk to 1%": "Set my maximum risk to 1% per trade.",
  "Pause trading": "Stop opening new trades for today.",
  "Close AI positions": "Close all positions opened by the AI.",
  "Explain last trade": "Explain why you entered this trade.",
  "Performance summary": "Give me a summary of today's trading performance.",
  "Switch strategy": "Switch to the RSI Reversal strategy.",
};
