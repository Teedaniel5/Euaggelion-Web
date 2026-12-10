import { env } from "./env";
import { DerivError } from "./deriv";

const PROVISIONING = "https://mt-provisioning-api-v1.agiliumtrade.agiliumtrade.ai";

function clientApiHost(region: string) {
  return `https://mt-client-api-v1.${region || "new-york"}.agiliumtrade.ai`;
}

async function metaApiFetch(url: string, authToken: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: {
      "auth-token": authToken,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = (body as any).message ?? (body as any).details ?? JSON.stringify(body).slice(0, 300);
    throw new DerivError("MetaApiError", `MetaApi returned HTTP ${res.status}: ${message}`);
  }
  return body as Record<string, any>;
}

export type ProvisionInput = {
  authToken: string;
  login: string;
  password: string;
  server: string;
  region: string;
};

export type BridgeAccountInfo = {
  login?: string;
  server?: string;
  currency?: string;
  balance?: number;
  equity?: number;
  margin?: number;
  freeMargin?: number;
  broker?: string;
  state?: string;
  connectionStatus?: string;
};

export async function provisionMetaApiAccount(input: ProvisionInput): Promise<{ bridgeAccountId: string; info: BridgeAccountInfo }> {
  const created = await metaApiFetch(`${PROVISIONING}/users/current/accounts`, input.authToken, {
    method: "POST",
    body: JSON.stringify({
      name: `Euaggelion ${input.login}`,
      login: input.login,
      password: input.password,
      server: input.server,
      region: input.region || "new-york",
      platform: "mt5",
      copyFactory: 1,
    }),
  });
  const bridgeAccountId = String(created._id ?? created.id ?? "");
  if (!bridgeAccountId) {
    throw new DerivError("MetaApiError", "MetaApi did not return an account id");
  }

  await metaApiFetch(`${PROVISIONING}/users/current/accounts/${bridgeAccountId}/deploy`, input.authToken, {
    method: "POST",
  });

  const deadline = Date.now() + 120_000;
  let state = "";
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 4000));
    const acct = await metaApiFetch(`${PROVISIONING}/users/current/accounts/${bridgeAccountId}`, input.authToken);
    state = String(acct.state ?? "");
    if (state === "DEPLOYED") break;
    if (state === "DEPLOY_FAILED" || state === "CREATE_FAILED") {
      throw new DerivError("MetaApiError", `MetaApi deployment failed with state ${state}. Check your MT5 login, password and server name.`);
    }
  }
  if (state !== "DEPLOYED") {
    throw new DerivError("MetaApiError", "MetaApi deployment timed out. The account may still come online; try Sync later.");
  }

  const info = await metaApiFetch(
    `${clientApiHost(input.region)}/users/current/accounts/${bridgeAccountId}/account-info`,
    input.authToken
  );
  return { bridgeAccountId, info: info as BridgeAccountInfo };
}

export async function getBridgeAccountInfo(authToken: string, bridgeAccountId: string, region: string): Promise<BridgeAccountInfo> {
  const info = await metaApiFetch(
    `${clientApiHost(region)}/users/current/accounts/${bridgeAccountId}/account-info`,
    authToken
  );
  return info as BridgeAccountInfo;
}

export type BridgeTradeResult = {
  ok: boolean;
  ticket?: string;
  price?: number;
  description: string;
};

export async function bridgeTrade(
  authToken: string,
  bridgeAccountId: string,
  region: string,
  payload: Record<string, unknown>
): Promise<BridgeTradeResult> {
  const res = await metaApiFetch(
    `${clientApiHost(region)}/users/current/accounts/${bridgeAccountId}/trade`,
    authToken,
    { method: "POST", body: JSON.stringify(payload) }
  );
  const numericCode = Number(res.numericCode ?? 0);
  const ok = numericCode === 10009 || numericCode === 10008 || res.positionId != null || res.orderId != null;
  return {
    ok,
    ticket: res.positionId != null ? String(res.positionId) : res.orderId != null ? String(res.orderId) : undefined,
    price: res.price != null ? Number(res.price) : undefined,
    description: `${numericCode ? `${numericCode} ` : ""}${res.description ?? "accepted"}`,
  };
}

export async function bridgePositions(authToken: string, bridgeAccountId: string, region: string) {
  const res = await metaApiFetch(
    `${clientApiHost(region)}/users/current/accounts/${bridgeAccountId}/positions`,
    authToken
  );
  return Array.isArray(res) ? res : ((res as any).positions ?? []);
}

export function bridgeConfiguredForEnv() {
  return env.mt5BridgeProvider === "metaapi" && Boolean(env.metaapiToken);
}
