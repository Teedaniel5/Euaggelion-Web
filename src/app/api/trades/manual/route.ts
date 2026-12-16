import { z } from "zod";
import { requireUser } from "@/server/auth";
import { handle, ok } from "@/server/api";
import { manualInstrumentSpec, manualTrade } from "@/server/trading";

export async function GET(req: Request) {
  return handle(async () => {
    const user = await requireUser();
    const instrument = new URL(req.url).searchParams.get("instrument");
    if (!instrument) return ok({ error: "instrument query parameter is required" }, { status: 400 });
    const res = await manualInstrumentSpec(user.id, instrument.trim().toUpperCase());
    if (!res.ok) return ok({ error: res.message, spec: null }, { status: 400 });
    return ok({ spec: res.spec });
  });
}

const schema = z.object({
  instrument: z.string().min(1).max(40),
  direction: z.enum(["BUY", "SELL"]),
  lotSize: z.number().positive().max(100),
  stopLoss: z.number().positive().nullable().optional(),
  takeProfit: z.number().positive().nullable().optional(),
});

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireUser();
    const body = schema.parse(await req.json());
    const res = await manualTrade({
      userId: user.id,
      instrument: body.instrument.trim().toUpperCase(),
      direction: body.direction,
      lotSize: body.lotSize,
      stopLoss: body.stopLoss ?? null,
      takeProfit: body.takeProfit ?? null,
    });
    return ok(res);
  });
}
