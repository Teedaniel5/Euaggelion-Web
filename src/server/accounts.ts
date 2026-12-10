import { prisma } from "./db";
import { decryptSecret, encryptSecret } from "./crypto";
import {
  verifyDerivToken, listMt5Logins, getMt5Summary, DerivError, type Mt5AccountSummary,
} from "./deriv";
import { notify } from "./notify";
import { audit } from "./audit";

export type ConnectResult = {
  ok: boolean
  accounts?: { login: string; kind: "DEMO" | "REAL"; server: string | null; currency: string; broker: string | null; balance: number }[];
  error?: string;
};

export async function connectDerivAccount(
  userId: string,
  apiToken: string,
  accountId: string
): Promise<ConnectResult> {
  try {
    const auth = await verifyDerivToken(apiToken, accountId);
    if (!auth.loginid) {
      return { ok: false, error: "Deriv did not return an account identity for this token." };
    }
    let logins: Awaited<ReturnType<typeof listMt5Logins>> = [];
    try {
      logins = await listMt5Logins(apiToken, accountId);
    } catch {
      logins = [];
    }
    const enc = encryptSecret(apiToken);

    const accounts: ConnectResult["accounts"] = [];
    if (logins.length === 0) {
      const kind = auth.isVirtual ? "DEMO" : "REAL";
      await prisma.tradingAccount.upsert({
        where: { userId_provider_login: { userId, provider: "deriv_mt5", login: auth.loginid } },
        create: {
          userId,
          provider: "deriv_mt5",
          login: auth.loginid,
          otpAccountId: accountId,
          kind,
          status: "CONNECTED",
          currency: auth.currency ?? "USD",
          broker: "Deriv",
          balance: auth.balance ?? 0,
          equity: auth.balance ?? 0,
          credentialCipher: enc.cipher,
          credentialIv: enc.iv,
          credentialTag: enc.tag,
          lastSyncAt: new Date(),
        },
        update: {
          status: "CONNECTED",
          otpAccountId: accountId,
          credentialCipher: enc.cipher,
          credentialIv: enc.iv,
          credentialTag: enc.tag,
          lastSyncAt: new Date(),
          balance: auth.balance ?? 0,
          equity: auth.balance ?? 0,
        },
      });
      accounts.push({ login: auth.loginid, kind, server: null, currency: auth.currency ?? "USD", broker: "Deriv", balance: auth.balance ?? 0 });
    } else {
      for (const m of logins) {
        const kind: "DEMO" | "REAL" = m.is_virtual === 1 ? "DEMO" : "REAL";
        await prisma.tradingAccount.upsert({
          where: { userId_provider_login: { userId, provider: "deriv_mt5", login: String(m.login) } },
          create: {
            userId,
            provider: "deriv_mt5",
            login: String(m.login),
            kind,
            status: "CONNECTED",
            server: m.server ?? null,
            broker: m.company ?? "Deriv",
            currency: m.currency ?? "USD",
            balance: m.balance ?? 0,
            equity: m.equity ?? m.balance ?? 0,
            margin: m.margin ?? 0,
            freeMargin: m.free_margin ?? 0,
            credentialCipher: enc.cipher,
            credentialIv: enc.iv,
            credentialTag: enc.tag,
            lastSyncAt: new Date(),
          },
          update: {
            status: "CONNECTED",
            server: m.server ?? null,
            broker: m.company ?? "Deriv",
            balance: m.balance ?? 0,
            equity: m.equity ?? m.balance ?? 0,
            margin: m.margin ?? 0,
            freeMargin: m.free_margin ?? 0,
            credentialCipher: enc.cipher,
            credentialIv: enc.iv,
            credentialTag: enc.tag,
            lastSyncAt: new Date(),
          },
        });
        accounts.push({
          login: String(m.login),
          kind,
          server: m.server ?? null,
          currency: m.currency ?? "USD",
          broker: m.company ?? "Deriv",
          balance: m.balance ?? 0,
        });
      }
    }

    await audit({
      userId,
      category: "ACCOUNT",
      action: "deriv_mt5_connected",
      detail: { accounts: accounts.map((a) => ({ login: a.login, kind: a.kind })) },
    });
    await notify(
      userId,
      "SYSTEM",
      "Deriv MT5 account connected",
      `${accounts.length} MT5 account(s) verified and connected.`
    );
    return { ok: true, accounts };
  } catch (error) {
    const message =
      error instanceof DerivError
        ? `Deriv API rejected the connection: ${error.message}`
        : error instanceof Error
          ? error.message
          : "Unknown connection error";
    await audit({ userId, category: "ACCOUNT", action: "deriv_mt5_connect_failed", detail: { message } });
    return { ok: false, error: message };
  }
}

export async function syncAccount(userId: string, accountId: string) {
  const account = await prisma.tradingAccount.findFirst({ where: { id: accountId, userId } });
  if (!account) throw new Error("Trading account not found");
  try {
    const token = decryptSecret({
      cipher: account.credentialCipher,
      iv: account.credentialIv,
      tag: account.credentialTag,
    });
    if (!account.otpAccountId) {
      throw new Error("This account was connected with the legacy method. Disconnect and reconnect it with your Deriv account ID and API token.");
    }
    const summary = await getMt5Summary(token, account.login, account.otpAccountId);
    const updated = await prisma.tradingAccount.update({
      where: { id: account.id },
      data: {
        status: "CONNECTED",
        balance: summary.balance ?? account.balance,
        equity: summary.equity ?? summary.balance ?? account.equity,
        margin: summary.margin ?? account.margin,
        freeMargin: summary.free_margin ?? account.freeMargin,
        currency: summary.currency ?? account.currency,
        lastSyncAt: new Date(),
      },
    });
    return updated;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Sync failed";
    await prisma.tradingAccount.update({
      where: { id: account.id },
      data: { status: "REQUIRES_ATTENTION" },
    });
    await notify(
      userId,
      "CONNECTION_ATTENTION",
      "Account connection requires attention",
      `Could not refresh ${account.login}: ${message}`
    );
    return prisma.tradingAccount.findUnique({ where: { id: account.id } });
  }
}

export async function syncAllAccounts(userId: string) {
  const accounts = await prisma.tradingAccount.findMany({ where: { userId } });
  for (const a of accounts) {
    await syncAccount(userId, a.id);
  }
  return prisma.tradingAccount.findMany({ where: { userId } });
}

export async function getPrimaryAccount(userId: string) {
  return prisma.tradingAccount.findFirst({
    where: { userId, status: "CONNECTED" },
    orderBy: { createdAt: "desc" },
  });
}
