import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { handle, ok } from "@/server/api";
import { getBridgeAccountInfo, bridgePositions } from "@/server/mt5Bridge";
import { decryptSecret } from "@/server/crypto";
import { executionBridgeLabel } from "@/server/execution";

/**
 * Consolidated live feed for the Live Trade Monitor. Everything that CAN come
 * from the broker does; anything broker-unreachable is clearly labelled with
 * its real source instead of being presented as live.
 */
export async function GET() {
  return handle(async () => {
    const user = await requireUser();
    const now = new Date().toISOString();

    const [accounts, openTrades, pendingProposals, notifications] = await Promise.all([
      prisma.tradingAccount.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } }),
      prisma.trade.findMany({ where: { userId: user.id, status: "OPEN" }, orderBy: { openedAt: "desc" } }),
      prisma.tradeProposal.findMany({ where: { userId: user.id, status: "PENDING" }, orderBy: { createdAt: "desc" }, take: 10 }),
      prisma.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 10 }),
    ]);

    const mt5 = accounts.find((a) => a.provider === "metaapi_mt5" && a.status === "CONNECTED" && a.bridgeAccountId && a.bridgeRegion) ?? null;

    let brokerAccount: {
      id: string;
      label: string;
      currency: string;
      balance: number | null;
      equity: number | null;
      margin: number | null;
      freeMargin: number | null;
      liveSource: "metaapi" | "unavailable";
      error?: string;
    } | null = null;

    let livePositions: Record<string, { profit: number; price: number; symbol: string; volume: number }> = {};
    let positionsSource: "metaapi" | "unavailable" = "unavailable";

    if (mt5 && mt5.bridgeAccountId && mt5.bridgeRegion) {
      const bridgeAccountId: string = mt5.bridgeAccountId;
      const region: string = mt5.bridgeRegion;
      const token = decryptSecret({ cipher: mt5.credentialCipher, iv: mt5.credentialIv, tag: mt5.credentialTag });
      const [info, positions] = await Promise.all([
        getBridgeAccountInfo(token, bridgeAccountId, region).catch((e) => ({ error: e instanceof Error ? e.message : "unreachable" })),
        bridgePositions(token, bridgeAccountId, region).catch(() => null),
      ]);
      if ("error" in info) {
        brokerAccount = {
          id: mt5.id,
          label: mt5.login,
          currency: "USD",
          balance: null,
          equity: null,
          margin: null,
          freeMargin: null,
          liveSource: "unavailable",
          error: info.error,
        };
      } else {
        brokerAccount = {
          id: mt5.id,
          label: mt5.login,
          currency: info.currency ?? "USD",
          balance: typeof info.balance === "number" ? info.balance : null,
          equity: typeof info.equity === "number" ? info.equity : null,
          margin: typeof info.margin === "number" ? info.margin : null,
          freeMargin: typeof info.freeMargin === "number" ? info.freeMargin : null,
          liveSource: "metaapi",
        };
      }
      if (positions && Array.isArray(positions)) {
        positionsSource = "metaapi";
        for (const p of positions as any[]) {
          if (p?.id) livePositions[p.id] = { profit: Number(p.profit ?? 0), price: Number(p.priceCurrent ?? 0), symbol: p.symbol ?? "", volume: Number(p.volume ?? 0) };
        }
      }
    }

    const enrichedTrades = openTrades.map((t) => {
      const live = t.brokerTicket ? livePositions[t.brokerTicket] : undefined;
      return {
        ...t,
        liveProfit: live ? live.profit : null,
        livePrice: live ? live.price : null,
        liveSource: live ? "metaapi" : "unavailable",
      };
    });

    return ok({
      timestamp: now,
      brokerAccount,
      openTrades: enrichedTrades,
      pendingProposals,
      notifications,
      positionsSource,
      executionBridge: { label: executionBridgeLabel() },
    });
  });
}
