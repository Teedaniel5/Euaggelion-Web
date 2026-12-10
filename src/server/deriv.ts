import WebSocket from "ws";
import { env } from "./env";

export type DerivResponse = Record<string, any> & { error?: { code: string; message: string } };

export class DerivError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

type Pending = { resolve: (v: DerivResponse) => void; reject: (e: Error) => void; accept: Set<string> };

const MSG_TYPE_MAP: Record<string, string[]> = {
  ticks_history: ["candles", "history", "tick"],
  ticks: ["tick"],
  active_symbols: ["active_symbols"],
  balance: ["balance"],
  mt5_login_list: ["mt5_login_list"],
  mt5_account: ["mt5_account"],
  portfolio: ["portfolio"],
  profit_table: ["profit_table"],
  ping: ["ping"],
  authorize: ["authorize"],
};

function acceptTypesFor(payload: Record<string, unknown>): Set<string> {
  const accept = new Set<string>(["error"]);
  for (const key of Object.keys(payload)) {
    if (key === "req_id" || key === "subscribe" || key === "passthrough") continue;
    for (const t of MSG_TYPE_MAP[key] ?? [key]) accept.add(t);
  }
  return accept;
}

class DerivSocket {
  private ws: WebSocket | null = null;
  private reqId = 1;
  private pending = new Map<number, Pending>();
  private connectPromise: Promise<void> | null = null;

  constructor(private endpoint: string, private useAppId: boolean) {}

  private connect(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return Promise.resolve();
    if (this.connectPromise) return this.connectPromise;

    this.connectPromise = new Promise((resolve, reject) => {
      const url = this.useAppId ? `${this.endpoint}?app_id=${env.derivAppId}` : this.endpoint;
      const ws = new WebSocket(url, { headers: { "User-Agent": "Mozilla/5.0" } });
      const timeout = setTimeout(() => {
        ws.terminate();
        reject(new DerivError("ConnectionTimeout", "Deriv API connection timed out"));
      }, 15000);

      ws.on("open", () => {
        clearTimeout(timeout);
        this.ws = ws;
        this.connectPromise = null;
        resolve();
      });
      ws.on("message", (data) => {
        try {
          const msg = JSON.parse(data.toString());
          let p: Pending | undefined;
          if (typeof msg.req_id === "number" && this.pending.has(msg.req_id)) {
            p = this.pending.get(msg.req_id);
            this.pending.delete(msg.req_id);
          } else {
            for (const [id, candidate] of this.pending) {
              if (candidate.accept.has(msg.msg_type)) {
                p = candidate;
                this.pending.delete(id);
                break;
              }
            }
          }
          if (!p) return;
          if (msg.error) {
            p.reject(new DerivError(msg.error.code ?? "ProviderError", msg.error.message ?? "Deriv API error"));
          } else {
            p.resolve(msg);
          }
        } catch {
          /* ignore malformed frames */
        }
      });
      ws.on("error", (err) => {
        clearTimeout(timeout);
        this.connectPromise = null;
        reject(new DerivError("ConnectionError", err.message));
      });
      ws.on("close", () => {
        this.ws = null;
        this.connectPromise = null;
        for (const [, p] of this.pending) {
          p.reject(new DerivError("ConnectionClosed", "Deriv API connection closed"));
        }
        this.pending.clear();
      });
    });

    return this.connectPromise;
  }

  async send(payload: Record<string, unknown>, ttlMs = 20000): Promise<DerivResponse> {
    await this.connect();
    const ws = this.ws!;
    const reqId = this.reqId++;
    return new Promise<DerivResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(reqId);
        reject(new DerivError("RequestTimeout", "Deriv API request timed out"));
      }, ttlMs);
      this.pending.set(reqId, {
        accept: acceptTypesFor(payload),
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      ws.send(JSON.stringify({ ...payload, req_id: reqId }));
    });
  }

  async close() {
    this.ws?.close();
    this.ws = null;
  }
}

const globalForDeriv = globalThis as unknown as { derivPublicSocket?: DerivSocket };
export const derivSocket = globalForDeriv.derivPublicSocket ?? new DerivSocket(env.derivEndpoint, false);
globalForDeriv.derivPublicSocket = derivSocket;

export type Mt5AccountSummary = {
  login: number;
  server: string;
  currency: string;
  balance: number;
  equity: number;
  margin?: number;
  free_margin?: number;
  margin_level?: number;
  is_virtual: number;
  company?: string;
  group?: string;
  leverage?: number;
};

export type DerivApiError = { status: number; code: string; message: string };

export type DerivAccountInfo = {
  account_id: string;
  balance?: number;
  currency?: string;
  account_type?: string;
  status?: string;
};

async function derivRest<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`${env.derivApiBase}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      "Deriv-App-ID": env.derivAppId,
      "Content-Type": "application/json",
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = (body as any).errors?.[0];
    throw new DerivError(
      err?.code ?? `HTTP_${res.status}`,
      err?.message ?? `Deriv REST API returned HTTP ${res.status}`
    );
  }
  return body as T;
}

export async function listDerivAccounts(token: string): Promise<DerivAccountInfo[]> {
  const body = await derivRest<any>(token, "/trading/v1/options/accounts");
  const list = Array.isArray(body) ? body : body.data ?? body.accounts ?? [];
  return list
    .filter((a: any) => a && typeof a.account_id === "string")
    .map((a: any) => ({
      account_id: a.account_id as string,
      balance: typeof a.balance === "number" ? a.balance : undefined,
      currency: typeof a.currency === "string" ? a.currency : undefined,
      account_type: typeof a.account_type === "string" ? a.account_type : undefined,
      status: typeof a.status === "string" ? a.status : undefined,
    }));
}

async function derivRestOtp(token: string, accountId: string): Promise<string> {
  const body = await derivRest<any>(token, `/trading/v1/options/accounts/${encodeURIComponent(accountId)}/otp`);
  const url = (body as any).data?.url;
  if (typeof url !== "string" || !url.startsWith("wss://")) {
    throw new DerivError("UnexpectedResponse", "Deriv OTP response did not contain a WebSocket URL");
  }
  return url;
}

async function withAccountSocket<T>(token: string, accountId: string, fn: (socket: DerivSocket) => Promise<T>): Promise<T> {
  const url = await derivRestOtp(token, accountId);
  const socket = new DerivSocket(url, false);
  try {
    return await fn(socket);
  } finally {
    await socket.close();
  }
}

export async function getAccountBalance(token: string, accountId: string) {
  return withAccountSocket(token, accountId, async (socket) => {
    const res = await socket.send({ balance: 1, subscribe: 0 });
    if (res.error) throw new DerivError(res.error.code, res.error.message);
    const balance = (res.balance ?? {}) as Record<string, any>;
    return {
      balance: typeof balance.balance === "number" ? balance.balance : undefined,
      currency: balance.currency as string | undefined,
      isVirtual: Boolean(balance.is_virtual),
    };
  });
}

export async function verifyDerivToken(token: string, accountId: string) {
  return withAccountSocket(token, accountId, async (socket) => {
    const res = await socket.send({ balance: 1, subscribe: 0 });
    if (res.error) throw new DerivError(res.error.code, res.error.message);
    const balance = (res.balance ?? {}) as Record<string, any>;
    return {
      email: balance.loginid as string | undefined,
      loginid: (balance.loginid ?? accountId) as string,
      fullname: undefined as string | undefined,
      currency: balance.currency as string | undefined,
      isVirtual: Boolean(balance.is_virtual),
      balance: typeof balance.balance === "number" ? balance.balance : undefined,
    };
  });
}

export async function listMt5Logins(token: string, accountId: string): Promise<Mt5AccountSummary[]> {
  return withAccountSocket(token, accountId, async (socket) => {
    const res = await socket.send({ mt5_login_list: 1 });
    if (res.error) throw new DerivError(res.error.code, res.error.message);
    return (res.mt5_login_list ?? []) as Mt5AccountSummary[];
  });
}

export async function getMt5Summary(token: string, login: string, accountId: string): Promise<Mt5AccountSummary> {
  return withAccountSocket(token, accountId, async (socket) => {
    const res = await socket.send({ mt5_account: login });
    if (res.error) throw new DerivError(res.error.code, res.error.message);
    return res.mt5_account as Mt5AccountSummary;
  });
}

export type DerivPosition = {
  contract_id: number | string;
  symbol?: string;
  contract_type?: string;
  buy_price?: number;
  current_spot?: number;
  profit?: number;
  purchase_time?: number;
  longcode?: string;
};

export async function listOpenPositions(token: string, accountId: string): Promise<DerivPosition[]> {
  return withAccountSocket(token, accountId, async (socket) => {
    const res = await socket.send({ portfolio: 1 });
    if (res.error) throw new DerivError(res.error.code, res.error.message);
    return (res.portfolio?.contracts ?? []) as DerivPosition[];
  });
}

export async function getProfitTable(token: string, accountId: string, limit = 50) {
  return withAccountSocket(token, accountId, async (socket) => {
    const res = await socket.send({ profit_table: 1, description: 1, limit, sort: "DESC" });
    if (res.error) throw new DerivError(res.error.code, res.error.message);
    return (res.profit_table?.transactions ?? []) as Record<string, any>[];
  });
}

export type ActiveSymbol = {
  symbol: string;
  display_name: string;
  market_display_name: string;
  exchange_is_open: number;
  submarket_display_name?: string;
};

export async function listActiveSymbols(): Promise<ActiveSymbol[]> {
  const res = await derivSocket.send({ active_symbols: "brief" });
  if (res.error) throw new DerivError(res.error.code, res.error.message);
  return (res.active_symbols ?? []) as ActiveSymbol[];
}

export type Candle = { time: number; open: number; high: number; low: number; close: number };

export async function getCandles(symbol: string, granularitySeconds: number, count: number): Promise<Candle[]> {
  const res = await derivSocket.send({
    ticks_history: symbol,
    adjust_start_time: 1,
    count,
    end: "latest",
    style: "candles",
    granularity: granularitySeconds,
  });
  if (res.error) throw new DerivError(res.error.code, res.error.message);
  const candles = res.candles ?? [];
  return candles.map((c: any) => ({
    time: c.epoch,
    open: Number(c.open),
    high: Number(c.high),
    low: Number(c.low),
    close: Number(c.close),
  }));
}

export async function getSpot(symbol: string): Promise<number> {
  const res = await derivSocket.send({ ticks: symbol });
  if (res.error) throw new DerivError(res.error.code, res.error.message);
  return Number(res.tick?.quote ?? 0);
}
