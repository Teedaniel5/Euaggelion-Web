import { z } from "zod";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { handle, ok } from "@/server/api";
import { connectDerivAccount, connectMt5Account } from "@/server/accounts";
import { integrationStatus } from "@/server/env";

export async function GET() {
  return handle(async () => {
    const user = await requireUser();
    const accounts = await prisma.tradingAccount.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      select: {
        id: true, login: true, kind: true, status: true, provider: true, broker: true,
        server: true, mt5Server: true, currency: true, balance: true, equity: true, margin: true,
        freeMargin: true, floatingPnl: true, lastSyncAt: true, createdAt: true,
      },
    });
    return ok({ accounts, integrations: integrationStatus() });
  });
}

const connectSchema = z.object({
  mode: z.enum(["deriv", "mt5"]).default("deriv"),
  apiToken: z.string().min(8).max(300).optional(),
  metaApiToken: z.string().min(8).max(300).optional(),
  mt5Login: z.string().min(1).max(100).optional(),
  mt5Password: z.string().min(1).max(200).optional(),
  mt5Server: z.string().min(1).max(150).optional(),
  region: z.string().min(1).max(50).optional(),
});

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireUser();
    const body = connectSchema.parse(await req.json());
    if (body.mode === "mt5") {
      if (!body.metaApiToken || !body.mt5Login || !body.mt5Password || !body.mt5Server || !body.region) {
        return ok(
          { error: "MetaApi token, MT5 login, MT5 trading password, server name and region are all required." },
          { status: 400 }
        );
      }
      const result = await connectMt5Account(user.id, {
        authToken: body.metaApiToken,
        login: body.mt5Login,
        password: body.mt5Password,
        server: body.mt5Server,
        region: body.region,
      });
      if (!result.ok) return ok({ error: result.error }, { status: 400 });
      return ok(result);
    }
    if (!body.apiToken) {
      return ok({ error: "A Deriv API token is required." }, { status: 400 });
    }
    const result = await connectDerivAccount(user.id, body.apiToken);
    if (!result.ok) return ok({ error: result.error }, { status: 400 });
    return ok(result);
  });
}

const disconnectSchema = z.object({ accountId: z.string() });

export async function DELETE(req: Request) {
  return handle(async () => {
    const user = await requireUser();
    const { accountId } = disconnectSchema.parse(await req.json());
    await prisma.tradingAccount.deleteMany({ where: { id: accountId, userId: user.id } });
    return ok({ ok: true });
  });
}
