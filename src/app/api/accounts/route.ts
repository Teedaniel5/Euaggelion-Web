import { z } from "zod";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { handle, ok } from "@/server/api";
import { connectDerivAccount } from "@/server/accounts";
import { integrationStatus } from "@/server/env";

export async function GET() {
  return handle(async () => {
    const user = await requireUser();
    const accounts = await prisma.tradingAccount.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      select: {
        id: true, login: true, kind: true, status: true, provider: true, broker: true,
        server: true, currency: true, balance: true, equity: true, margin: true,
        freeMargin: true, floatingPnl: true, lastSyncAt: true, createdAt: true,
      },
    });
    return ok({ accounts, integrations: integrationStatus() });
  });
}

const connectSchema = z.object({ apiToken: z.string().min(8).max(300), accountId: z.string().min(4).max(40) });

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireUser();
    const { apiToken, accountId } = connectSchema.parse(await req.json());
    const result = await connectDerivAccount(user.id, apiToken, accountId.trim());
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
