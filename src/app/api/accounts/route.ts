import { z } from "zod";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { handle, ok } from "@/server/api";
import { connectDerivAccount, connectMt5Account } from "@/server/accounts";
import { env, integrationStatus } from "@/server/env";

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
  // Optional: when omitted, the platform's own MetaApi token (METAAPI_TOKEN env) is used.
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
      if (!body.mt5Login || !body.mt5Password || !body.mt5Server) {
        return ok(
          { error: "Your MT5 login, trading password and server name are all required - the same three details you use to log in to MT5 on Deriv." },
          { status: 400 }
        );
      }
      // Resolve the bridge token: the visitor's own, or the platform's configured one.
      const authToken = body.metaApiToken?.trim() || env.metaapiToken || "";
      if (!authToken) {
        return ok(
          {
            error:
              "No MetaApi bridge token is available. Either add your own MetaApi token under Advanced, or the site owner can configure METAAPI_TOKEN in the hosting environment to make this a one-step connection for everyone.",
          },
          { status: 400 }
        );
      }
      const result = await connectMt5Account(user.id, {
        authToken,
        login: body.mt5Login,
        password: body.mt5Password,
        server: body.mt5Server,
        region: body.region || "new-york",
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
