import { prisma } from "./db";
import { decryptSecret, encryptSecret } from "./crypto";
import {
  listDerivAccounts, verifyDerivToken, getAccountBalance, getMt5Summary, DerivError,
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
  apiToken: string
): Promise<ConnectResult> {
  try {
    const derivAccounts = await listDerivAccounts(apiToken);
    if (derivAccounts.length === 0) {
      return { ok: false, error: "Deriv returned no Options trading accounts for this token. Create an account at app.deriv.com first." };
    }
    const enc = encryptSecret(apiToken);
    const accounts: ConnectResult["accounts"] = [];
    let lastError: string | null = null;

    for (const da of derivAccounts.slice(0, 5)) {
      const kind: "DEMO" | "REAL" = da.account_type === "real" ? "REAL" : "DEMO";
      let balance = da.balance ?? 0;
      let currency = da.currency ?? "USD";
      try {
        await verifyDerivToken(apiToken, da.account_id);
        const live = await getAccountBalance(apiToken, da.account_id);
        balance = live.balance ?? balance;
        currency = live.currency ?? currency;
      } catch (error) {
        lastError = error instanceof Error ? error.message : "Verification failed";
      }
      await prisma.tradingAccount.upsert({
        where: { userId_provider_login: { userId, provider: "deriv_mt5", login: da.account_id } },
        create: {
          userId,
          provider: "deriv_mt5",
          login: da.account_id,
          otpAccountId: da.account_id,
          kind,
          status: "CONNECTED",
          currency,
          broker: "Deriv",
          balance,
          equity: balance,
          credentialCipher: enc.cipher,
          credentialIv: enc.iv,
          credentialTag: enc.tag,
          lastSyncAt: new Date(),
        },
        update: {
          status: "CONNECTED",
          otpAccountId: da.account_id,
          kind,
          currency,
          balance,
          equity: balance,
          credentialCipher: enc.cipher,
          credentialIv: enc.iv,
          credentialTag: enc.tag,
          lastSyncAt: new Date(),
        },
      });
      accounts.push({ login: da.account_id, kind, server: null, currency, broker: "Deriv", balance });
    }

    if (accounts.length === 0 && lastError) {
      return { ok: false, error: `Deriv API rejected the connection: ${lastError}` };
    }

    await audit({
      userId,
      category: "ACCOUNT",
      action: "deriv_account_connected",
      detail: { accounts: accounts.map((a) => ({ login: a.login, kind: a.kind })) },
    });
    await notify(
      userId,
      "SYSTEM",
      "Deriv account connected",
      `${accounts.length} Deriv account(s) verified and connected.`
    );
    return { ok: true, accounts };
  } catch (error) {
    const message =
      error instanceof DerivError
        ? `Deriv API rejected the connection: ${error.message}`
        : error instanceof Error
          ? error.message
          : "Unknown connection error";
    await audit({ userId, category: "ACCOUNT", action: "deriv_account_connect_failed", detail: { message } });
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
    let balance = account.balance;
    let equity = account.equity;
    let currency = account.currency;
    let margin = account.margin;
    let freeMargin = account.freeMargin;
    try {
      const summary = await getMt5Summary(token, account.login, account.otpAccountId);
      balance = summary.balance ?? balance;
      equity = summary.equity ?? summary.balance ?? equity;
      margin = summary.margin ?? margin;
      freeMargin = summary.free_margin ?? freeMargin;
      currency = summary.currency ?? currency;
    } catch {
      const live = await getAccountBalance(token, account.otpAccountId);
      balance = live.balance ?? balance;
      equity = live.balance ?? equity;
      currency = live.currency ?? currency;
    }
    const updated = await prisma.tradingAccount.update({
      where: { id: account.id },
      data: {
        status: "CONNECTED",
        balance,
        equity,
        margin,
        freeMargin,
        currency,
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
