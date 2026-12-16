import { randomBytes } from "crypto";
import { env } from "./env";
import { DerivError } from "./deriv";

const PROVISIONING = "https://mt-provisioning-api-v1.agiliumtrade.agiliumtrade.ai";

function clientApiHost(region: string) {
  return `https://mt-client-api-v1.${region || "new-york"}.agiliumtrade.ai`;
}

// MetaApi provisioning API requires a random 32-character transaction id header
// on every request so it can identify/deduplicate transactions.
function transactionId() {
  return randomBytes(16).toString("hex");
}

async function metaApiFetch(url: string, authToken: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: {
      "auth-token": authToken,
      "Content-Type": "application/json",
      Accept: "application/json",
      "transaction-id": transactionId(),
      ...(init?.headers ?? {}),
    },
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, any>;
  if (!res.ok) {
    // Surface everything MetaApi tells us: message plus structured details
    // (e.g. E_SRV_NOT_FOUND carries suggested server names in details).
    const base = body.message ?? body.error ?? "error";
    let detail = "";
    if (body.details) {
      detail = typeof body.details === "string" ? body.details : JSON.stringify(body.details);
    } else if (!body.message && Object.keys(body).length) {
      detail = JSON.stringify(body).slice(0, 400);
    }
    throw new DerivError("MetaApiError", `MetaApi returned HTTP ${res.status}: ${base}${detail ? ` [${detail}]` : ""}`);
  }
  return body;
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

const MAGIC = 770077; // magic number stamped on trades placed through the bridge

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

// Create the bridge account. MetaApi answers HTTP 202 (a SUCCESS status) with
// an "AcceptedError" body like { id: 6729, message: "Automatic broker settings
// detection is in progress, please retry in 60 seconds" } while it contacts the
// broker — that body is NOT an account. We must keep polling with the SAME
// transaction-id until a real account ({ id, state }) comes back.
async function createWithRetry(input: ProvisionInput): Promise<Record<string, any>> {
  const payload = {
    name: `Euaggelion ${input.login}`,
    login: input.login,
    password: input.password,
    server: input.server,
    region: input.region || "new-york",
    platform: "mt5" as const,
    magic: MAGIC,
    // Broker company keywords help MetaApi's automatic broker-settings
    // detection find Deriv servers quickly.
    keywords: ["Deriv", "Deriv Limited", "Deriv (SVG) LLC"],
  };
  // Idempotent reconnect: if an account with the same login+server already
  // exists for this MetaApi token, reuse it instead of creating duplicates
  // (repeated attempts would otherwise exhaust the free-tier quota).
  const existing = await metaApiFetch(`${PROVISIONING}/users/current/accounts`, input.authToken).catch(() => null);
  const existingList = Array.isArray(existing) ? (existing as Record<string, any>[]) : [];
  const match = existingList.find(
    (a) => String(a.login ?? "") === String(input.login) && String(a.server ?? "") === input.server
  );
  if (match) {
    const reusedId = String(match._id ?? match.id ?? "");
    if (reusedId) return { _id: reusedId, state: String(match.state ?? ""), region: match.region };
  }

  // Reuse one transaction id across retries — required by MetaApi so 202
  // responses poll the same logical request instead of starting a new one.
  const txnId = transactionId();
  const deadline = Date.now() + 240_000;
  let lastMessage = "";
  while (Date.now() < deadline) {
    let body: Record<string, any>;
    try {
      body = await metaApiFetch(`${PROVISIONING}/users/current/accounts`, input.authToken, {
        method: "POST",
        body: JSON.stringify(payload),
        headers: { "transaction-id": txnId },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      const wait = msg.match(/retry in (\d+) seconds/i);
      if (wait) {
        await sleep(Math.min(Number(wait[1]), 60) * 1000);
        continue;
      }
      throw err;
    }
    const accountId = body._id ?? body.id;
    const looksLikeAccount = Boolean(accountId) && typeof body.state === "string" && !body.error;
    if (looksLikeAccount) return body;
    // 202-style AcceptedError (or unexpected body): wait for the suggested
    // interval and poll again with the same transaction id.
    lastMessage = typeof body.message === "string" ? body.message : JSON.stringify(body).slice(0, 200);
    const wait = lastMessage.match(/retry in (\d+) seconds/i);
    await sleep(Math.min(wait ? Number(wait[1]) : 15, 60) * 1000);
  }
  throw new DerivError("MetaApiError", `MetaApi account setup is taking longer than expected (${lastMessage || "no response detail"}). Please wait a minute and try connecting again.`);
}

export async function provisionMetaApiAccount(input: ProvisionInput): Promise<{ bridgeAccountId: string; region: string; info: BridgeAccountInfo }> {
  const created = await createWithRetry(input);
  const bridgeAccountId = String(created._id ?? created.id ?? "");
  if (!bridgeAccountId) {
    throw new DerivError("MetaApiError", "MetaApi did not return an account id");
  }

  try {
    await metaApiFetch(`${PROVISIONING}/users/current/accounts/${bridgeAccountId}/deploy`, input.authToken, {
      method: "POST",
    });
  } catch (err) {
    throw new DerivError("MetaApiError", `MetaApi could not start the cloud server for your account: ${err instanceof Error ? err.message : err}`);
  }

  const deadline = Date.now() + 120_000;
  let state = "";
  let actualRegion = input.region || "new-york";
  while (Date.now() < deadline) {
    await sleep(4000);
    const acct = await metaApiFetch(`${PROVISIONING}/users/current/accounts/${bridgeAccountId}`, input.authToken);
    state = String(acct.state ?? "");
    // MetaApi may deploy the account to a different region than requested —
    // always use the region from the account entity itself.
    if (typeof acct.region === "string" && acct.region) actualRegion = acct.region;
    if (state === "DEPLOYED") break;
    if (state === "DEPLOY_FAILED" || state === "CREATE_FAILED") {
      throw new DerivError("MetaApiError", `MetaApi deployment failed with state ${state}. Check your MT5 login, password and server name.`);
    }
  }
  if (state !== "DEPLOYED") {
    throw new DerivError("MetaApiError", "MetaApi deployment timed out. The account may still come online; try Sync later.");
  }

  // The freshly deployed connection can take a few seconds to become reachable
  // on the regional client API — retry a handful of times before giving up.
  let info: Record<string, any> | null = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt > 0) await sleep(5000);
    try {
      info = await metaApiFetch(
        `${clientApiHost(actualRegion)}/users/current/accounts/${bridgeAccountId}/account-information`,
        input.authToken
      );
      break;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (attempt === 3 || !/404|not found/i.test(message)) throw err;
    }
  }
  if (!info) {
    throw new DerivError("MetaApiError", "MetaApi deployed your account but the connection is still starting up. Please try connecting again in a minute.");
  }
  return { bridgeAccountId, region: actualRegion, info: info as BridgeAccountInfo };
}

export async function getBridgeAccountInfo(authToken: string, bridgeAccountId: string, region: string): Promise<BridgeAccountInfo> {
  const info = await metaApiFetch(
    `${clientApiHost(region)}/users/current/accounts/${bridgeAccountId}/account-information`,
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

export type SymbolSpec = {
  symbol: string;
  tickSize: number;
  tickValue: number;
  minVolume: number;
  maxVolume: number;
  volumeStep: number;
};

// Map the app's Deriv instrument codes to the symbol names used on Deriv MT5
// servers. Falls back to exact/case-insensitive matching against the account's
// real symbol list when no mapping entry exists.
const INSTRUMENT_TO_MT5: Record<string, string> = {
  R_10: "Volatility 10 Index",
  R_25: "Volatility 25 Index",
  R_50: "Volatility 50 Index",
  R_75: "Volatility 75 Index",
  R_100: "Volatility 100 Index",
  "1HZ10V": "Volatility 10 (1s) Index",
  "1HZ25V": "Volatility 25 (1s) Index",
  "1HZ50V": "Volatility 50 (1s) Index",
  "1HZ75V": "Volatility 75 (1s) Index",
  "1HZ100V": "Volatility 100 (1s) Index",
  BOOM300: "Boom 300 Index",
  BOOM500: "Boom 500 Index",
  BOOM1000: "Boom 1000 Index",
  CRASH300: "Crash 300 Index",
  CRASH500: "Crash 500 Index",
  CRASH1000: "Crash 1000 Index",
  stpRNG: "Step Index",
};

function normalizeSymbol(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export async function listBridgeSymbols(authToken: string, bridgeAccountId: string, region: string): Promise<string[]> {
  try {
    const res = await metaApiFetch(
      `${clientApiHost(region)}/users/current/accounts/${bridgeAccountId}/symbols`,
      authToken
    );
    return Array.isArray(res) ? (res as string[]) : [];
  } catch {
    return [];
  }
}

export async function resolveMt5Symbol(
  authToken: string,
  bridgeAccountId: string,
  region: string,
  instrument: string
): Promise<string | null> {
  const candidates = [instrument, INSTRUMENT_TO_MT5[instrument]].filter(Boolean) as string[];
  const symbols = await listBridgeSymbols(authToken, bridgeAccountId, region);
  if (!symbols.length) return candidates[0];
  for (const candidate of candidates) {
    if (symbols.includes(candidate)) return candidate;
  }
  const normalized = new Map(symbols.map((s) => [normalizeSymbol(s), s]));
  for (const candidate of candidates) {
    const hit = normalized.get(normalizeSymbol(candidate));
    if (hit) return hit;
  }
  return null;
}

export async function getSymbolSpecification(
  authToken: string,
  bridgeAccountId: string,
  region: string,
  mt5Symbol: string
): Promise<SymbolSpec | null> {
  const res = await metaApiFetch(
    `${clientApiHost(region)}/users/current/accounts/${bridgeAccountId}/symbols/${encodeURIComponent(mt5Symbol)}/specification`,
    authToken
  );
  const spec = res as Record<string, any>;
  if (!spec || typeof spec !== "object") return null;
  return {
    symbol: String(spec.symbol ?? mt5Symbol),
    tickSize: Number(spec.tickSize ?? 0),
    tickValue: Number(spec.tickValue ?? 0),
    minVolume: Number(spec.minVolume ?? 0),
    maxVolume: Number(spec.maxVolume ?? 0),
    volumeStep: Number(spec.volumeStep ?? 0.01),
  };
}

export async function getSymbolCurrentPrice(
  authToken: string,
  bridgeAccountId: string,
  region: string,
  mt5Symbol: string
): Promise<{ bid: number; ask: number } | null> {
  const res = await metaApiFetch(
    `${clientApiHost(region)}/users/current/accounts/${bridgeAccountId}/symbols/${encodeURIComponent(mt5Symbol)}/current-price`,
    authToken
  );
  const price = res as Record<string, any>;
  const bid = Number(price?.bid ?? NaN);
  const ask = Number(price?.ask ?? NaN);
  if (!Number.isFinite(bid) && !Number.isFinite(ask)) return null;
  return { bid, ask };
}

export function bridgeConfiguredForEnv() {
  return env.mt5BridgeProvider === "metaapi" && Boolean(env.metaapiToken);
}
