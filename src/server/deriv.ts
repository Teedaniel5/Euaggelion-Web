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

type Pending = { resolve: (v: DerivResponse) => void; reject: (e: Error) => void };

class DerivSocket {
  private ws: WebSocket | null = null;
  private reqId = 1;
  private pending = new Map<number, Pending>();
  private connectPromise: Promise<void> | null = null;

  private connect(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return Promise.resolve();
    if (this.connectPromise) return this.connectPromise;

    this.connectPromise = new Promise((resolve, reject) => {
      const url = `${env.derivEndpoint}?app_id=${env.derivAppId}`;
      const ws = new WebSocket(url);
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
          if (typeof msg.req_id === "number" && this.pending.has(msg.req_id)) {
            const p = this.pending.get(msg.req_id)!;
            this.pending.delete(msg.req_id);
            if (msg.error) {
              p.reject(new DerivError(msg.error.code, msg.error.message));
            } else {
              p.resolve(msg);
            }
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

  async sendAuthorized(token: string, payload: Record<string, unknown>): Promise<DerivResponse> {
    const authed = await this.send({ authorize: token });
    if (authed.error) throw new DerivError(authed.error.code, authed.error.message);
    return this.send(payload);
  }
}

const globalForDeriv = globalThis as unknown as { derivSocket?: DerivSocket };
export const derivSocket = globalForDeriv.derivSocket ?? new DerivSocket();
globalForDeriv.derivSocket = derivSocket;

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

export async function verifyDerivToken(token: string) {
  const res = await derivSocket.send({ authorize: token });
  if (res.error) throw new DerivError(res.error.code, res.error.message);
  const auth = res.authorize ?? {};
  return {
    email: auth.email as string | undefined,
    loginid: auth.loginid as string | undefined,
    fullname: (auth.fullname || auth.name) as string | undefined,
    currency: auth.currency as string | undefined,
    isVirtual: Boolean(auth.is_virtual),
    balance: typeof auth.balance === "number" ? auth.balance : undefined,
  };
}

export async function listMt5Logins(token: string): Promise<Mt5AccountSummary[]> {
  const res = await derivSocket.sendAuthorized(token, { mt5_login_list: 1 });
  return (res.mt5_login_list ?? []) as Mt5AccountSummary[];
}

export async function getMt5Summary(token: string, login: string): Promise<Mt5AccountSummary> {
  const res = await derivSocket.sendAuthorized(token, { mt5_account: login });
  if (res.error) throw new DerivError(res.error.code, res.error.message);
  return res.mt5_account as Mt5AccountSummary;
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

export async function listOpenPositions(token: string): Promise<DerivPosition[]> {
  const res = await derivSocket.sendAuthorized(token, { portfolio: 1 });
  return (res.portfolio?.contracts ?? []) as DerivPosition[];
}

export async function getProfitTable(token: string, limit = 50) {
  const res = await derivSocket.sendAuthorized(token, {
    profit_table: 1,
    description: 1,
    limit,
    sort: "DESC",
  });
  return (res.profit_table?.transactions ?? []) as Record<string, any>[];
}

export type ActiveSymbol = {
  symbol: string;
  display_name: string;
  market_display_name: string;
  exchange_is_open: number;
  submarket_display_name?: string;
};

export async function listActiveSymbols(): Promise<ActiveSymbol[]> {
  const res = await derivSocket.send({ active_symbols: "brief", product_type: "basic" });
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
