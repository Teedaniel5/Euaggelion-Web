import { requireUser } from "@/server/auth";
import { handle, ok } from "@/server/api";
import { fetchCandles, fetchInstruments, symbolLabel } from "@/server/marketData";

export async function GET(req: Request) {
  return handle(async () => {
    await requireUser();
    const url = new URL(req.url);
    const symbol = url.searchParams.get("symbol") || "R_75";
    const timeframe = url.searchParams.get("timeframe") || "M15";
    const [snapshot, instruments] = await Promise.all([
      fetchCandles(symbol, timeframe, Number(url.searchParams.get("count") ?? 200)),
      fetchInstruments(),
    ]);
    return ok({
      symbol,
      label: symbolLabel(symbol),
      timeframe,
      source: snapshot.source,
      error: snapshot.error ?? null,
      candles: snapshot.candles,
      spot: snapshot.spot,
      instruments: instruments.slice(0, 60),
    });
  });
}
