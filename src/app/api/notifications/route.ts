import { z } from "zod";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { handle, ok } from "@/server/api";

export async function GET() {
  return handle(async () => {
    const user = await requireUser();
    const [notifications, unread] = await Promise.all([
      prisma.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 50 }),
      prisma.notification.count({ where: { userId: user.id, read: false } }),
    ]);
    return ok({ notifications, unread });
  });
}

const schema = z.object({ ids: z.array(z.string()).optional(), all: z.boolean().optional() });

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireUser();
    const { ids, all } = schema.parse(await req.json().catch(() => ({})));
    if (all || !ids) {
      await prisma.notification.updateMany({ where: { userId: user.id, read: false }, data: { read: true } });
    } else if (ids.length) {
      await prisma.notification.updateMany({ where: { userId: user.id, id: { in: ids } }, data: { read: true } });
    }
    return ok({ ok: true });
  });
}
