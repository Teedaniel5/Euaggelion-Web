import { env } from "./env";
import { audit } from "./audit";

export type ExecutionRequest = {
  userId: string;
  accountId: string;
  instrument: string;
  direction: "BUY" | "SELL";
  lotSize: number;
  stopLoss: number | null;
  takeProfit: number | null;
  proposalId?: string | null;
};

export type ExecutionResult = {
  executed: boolean;
  ticket?: string;
  filledPrice?: number;
  provider: string;
  message: string;
  brokerNote?: string;
};

export type CloseResult = {
  closed: boolean;
  message: string;
  provider: string;
};

export function executionBridgeConfigured() {
  return env.mt5BridgeProvider === "metaapi" && Boolean(env.metaapiToken);
}

export function executionBridgeLabel() {
  if (executionBridgeConfigured()) return "MetaApi MT5 bridge";
  return "Not configured - order execution unavailable";
}

/**
 * Executes an order through the configured MT5 execution bridge.
 *
 * The Deriv API exposes MT5 account information but does not accept MT5 order
 * placement, so live execution requires a bridge (MetaApi) configured via
 * environment variables. When no bridge is configured this returns a
 * deterministic "not configured" outcome - it never fakes a fill.
 */
export async function executeOrder(req: ExecutionRequest): Promise<ExecutionResult> {
  await audit({
    userId: req.userId,
    category: "EXECUTION_REQUEST",
    action: "execute_order",
    detail: { ...req },
  });

  if (!executionBridgeConfigured()) {
    const message =
      "MT5 order execution is not configured on this deployment. Connect an execution bridge (e.g. MetaApi) via environment variables to enable live order routing. This trade was NOT sent to any broker.";
    await audit({
      userId: req.userId,
      category: "BROKER_RESPONSE",
      action: "execution_unavailable",
      detail: { proposalId: req.proposalId, instrument: req.instrument },
    });
    return { executed: false, provider: "none", message };
  }

  try {
    const base = "https://api.metaapi.cloud";
    const res = await fetch(
      `${base}/clients/api/v2/accounts/${env.metaapiAccountId}/trade`,
      {
        method: "POST",
        headers: {
          "auth-token": env.metaapiToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: req.direction,
          symbol: req.instrument,
          volume: req.lotSize,
          stopLoss: req.stopLoss ?? undefined,
          takeProfit: req.takeProfit ?? undefined,
        }),
      }
    );
    const body = await res.json().catch(() => ({}));
    await audit({
      userId: req.userId,
      category: "BROKER_RESPONSE",
      action: "execute_order_response",
      detail: { status: res.status, body, proposalId: req.proposalId },
    });
    if (!res.ok) {
      return {
        executed: false,
        provider: "metaapi",
        message: `Broker rejected the order (HTTP ${res.status}).`,
        brokerNote: JSON.stringify(body).slice(0, 500),
      };
    }
    return {
      executed: true,
      ticket: String(body.positionId ?? body.orderId ?? ""),
      filledPrice: body.price ? Number(body.price) : undefined,
      provider: "metaapi",
      message: "Order accepted by the execution bridge.",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Execution bridge request failed";
    await audit({
      userId: req.userId,
      category: "BROKER_RESPONSE",
      action: "execute_order_error",
      detail: { message, proposalId: req.proposalId },
    });
    return { executed: false, provider: "metaapi", message: `Execution bridge error: ${message}` };
  }
}

export async function closePosition(
  userId: string,
  ticket: string
): Promise<CloseResult> {
  await audit({
    userId,
    category: "EXECUTION_REQUEST",
    action: "close_position",
    detail: { ticket },
  });
  if (!executionBridgeConfigured()) {
    return {
      closed: false,
      provider: "none",
      message:
        "MT5 execution bridge is not configured, so platform-side close commands cannot be routed to the broker. Close this position from your MT5 terminal, or configure a bridge to enable it here.",
    };
  }
  try {
    const base = "https://api.metaapi.cloud";
    const res = await fetch(
      `${base}/clients/api/v2/accounts/${env.metaapiAccountId}/positions/${ticket}/close`,
      {
        method: "POST",
        headers: { "auth-token": env.metaapiToken },
      }
    );
    if (!res.ok) {
      return { closed: false, provider: "metaapi", message: `Broker rejected the close (HTTP ${res.status}).` };
    }
    return { closed: true, provider: "metaapi", message: "Position close submitted to the broker." };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Execution bridge request failed";
    return { closed: false, provider: "metaapi", message: `Execution bridge error: ${message}` };
  }
}
