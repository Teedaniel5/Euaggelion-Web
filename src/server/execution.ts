import { prisma } from "./db";
import { decryptSecret } from "./crypto";
import { env } from "./env";
import { audit } from "./audit";
import { bridgeTrade } from "./mt5Bridge";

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

type BridgeRoute = {
  token: string;
  bridgeAccountId: string;
  region: string;
  provider: string;
};

function envFallbackConfigured() {
  return (
    env.mt5BridgeProvider === "metaapi" &&
    Boolean(env.metaapiToken) &&
    Boolean(env.metaapiAccountId)
  );
}

export function executionBridgeConfigured() {
  return envFallbackConfigured();
}

export function executionBridgeLabel() {
  if (envFallbackConfigured()) return "MetaApi MT5 bridge (deployment account)";
  return "Per-account MetaApi bridge - connect your MT5 login details on the Accounts page";
}

async function resolveRoute(
  userId: string,
  accountId: string | null | undefined
): Promise<{ route?: BridgeRoute; provider: string; message?: string }> {
  let providerHint = "none";
  if (accountId) {
    const account = await prisma.tradingAccount.findFirst({
      where: { id: accountId, userId },
    });
    providerHint = account?.provider ?? providerHint;
    // An explicitly selected Deriv API/Options account is not an MT5 execution
    // account. Never fall through to a platform-wide MetaApi account.
    if (account && account.provider !== "metaapi_mt5") {
      return {
        provider: account.provider,
        message: "This connected account is not an MT5 trading-terminal account. Connect the MT5 login separately through MetaApi before placing orders.",
      };
    }
    if (account?.provider === "metaapi_mt5") {
      if (!account.bridgeAccountId || !account.bridgeRegion) {
        return {
          provider: "metaapi_mt5",
          message:
            "This MT5 account is missing its bridge deployment details. Disconnect and reconnect it on the Accounts page.",
        };
      }
      const token = decryptSecret({
        cipher: account.credentialCipher,
        iv: account.credentialIv,
        tag: account.credentialTag,
      });
      return {
        route: {
          token,
          bridgeAccountId: account.bridgeAccountId,
          region: account.bridgeRegion,
          provider: "metaapi_mt5",
        },
        provider: "metaapi_mt5",
      };
    }
  }
  if (envFallbackConfigured()) {
    return {
      route: {
        token: env.metaapiToken,
        bridgeAccountId: env.metaapiAccountId,
        region: "new-york",
        provider: "metaapi",
      },
      provider: "metaapi",
    };
  }
  return {
    provider: providerHint,
    message:
      "Order execution is not connected for this account. Connect your MT5 login details (login, password, server, MetaApi region) on the Accounts page to route live orders. This trade was NOT sent to any broker.",
  };
}

export async function executeOrder(req: ExecutionRequest): Promise<ExecutionResult> {
  await audit({
    userId: req.userId,
    category: "EXECUTION_REQUEST",
    action: "execute_order",
    detail: { ...req },
  });

  const { route, provider, message } = await resolveRoute(req.userId, req.accountId);
  if (!route) {
    await audit({
      userId: req.userId,
      category: "BROKER_RESPONSE",
      action: "execution_unavailable",
      detail: { proposalId: req.proposalId, instrument: req.instrument, provider },
    });
    return { executed: false, provider, message: message ?? "Execution unavailable." };
  }

  try {
    const res = await bridgeTrade(route.token, route.bridgeAccountId, route.region, {
      actionType: `ORDER_TYPE_${req.direction}`,
      symbol: req.instrument,
      volume: req.lotSize,
      stopLoss: req.stopLoss ?? undefined,
      takeProfit: req.takeProfit ?? undefined,
    });
    await audit({
      userId: req.userId,
      category: "BROKER_RESPONSE",
      action: "execute_order_response",
      detail: { ok: res.ok, ticket: res.ticket, description: res.description, proposalId: req.proposalId },
    });
    if (!res.ok) {
      return {
        executed: false,
        provider: route.provider,
        message: `Broker rejected the order (${res.description}).`,
        brokerNote: res.description,
      };
    }
    return {
      executed: true,
      ticket: res.ticket,
      filledPrice: res.price,
      provider: route.provider,
      message: `Order executed and confirmed by the broker (${res.description}).`,
    };
  } catch (error) {
    const errMessage = error instanceof Error ? error.message : "Execution bridge request failed";
    await audit({
      userId: req.userId,
      category: "BROKER_RESPONSE",
      action: "execute_order_error",
      detail: { message: errMessage, proposalId: req.proposalId },
    });
    return { executed: false, provider: route.provider, message: `Execution bridge error: ${errMessage}` };
  }
}

export async function closePosition(
  userId: string,
  ticket: string,
  accountId?: string | null
): Promise<CloseResult> {
  await audit({
    userId,
    category: "EXECUTION_REQUEST",
    action: "close_position",
    detail: { ticket, accountId: accountId ?? null },
  });

  const { route, provider, message } = await resolveRoute(userId, accountId);
  if (!route) {
    return {
      closed: false,
      provider,
      message:
        message ??
        "MT5 execution is not connected, so platform-side close commands cannot be routed to the broker. Close this position from your MT5 terminal.",
    };
  }

  try {
    const res = await bridgeTrade(route.token, route.bridgeAccountId, route.region, {
      actionType: "POSITION_CLOSE",
      positionId: ticket,
    });
    await audit({
      userId,
      category: "BROKER_RESPONSE",
      action: "close_position_response",
      detail: { ok: res.ok, ticket, description: res.description },
    });
    if (!res.ok) {
      return { closed: false, provider: route.provider, message: `Broker rejected the close (${res.description}).` };
    }
    return { closed: true, provider: route.provider, message: `Position close confirmed by the broker (${res.description}).` };
  } catch (error) {
    const errMessage = error instanceof Error ? error.message : "Execution bridge request failed";
    return { closed: false, provider: route.provider, message: `Execution bridge error: ${errMessage}` };
  }
}
