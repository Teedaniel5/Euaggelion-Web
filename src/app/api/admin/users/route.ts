import { z } from "zod";
import { prisma } from "@/server/db";
import { requireAdmin } from "@/server/auth";
import { handle, ok } from "@/server/api";
import { audit } from "@/server/audit";

export async function GET() {
  return handle(async () => {
    await requireAdmin();
    const users = await prisma.user.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true, email: true, name: true, role: true, createdAt: true,
        subscription: { select: { tier: true, status: true } },
        accounts: { select: { login: true, kind: true, status: true } },
        _count: { select: { trades: true } },
      },
    });
    return ok({ users });
  });
}

const schema = z.object({
  userId: z.string(),
  action: z.enum(["make_admin", "remove_admin", "delete"]),
});

export async function POST(req: Request) {
  return handle(async () => {
    const admin = await requireAdmin();
    const { userId, action } = schema.parse(await req.json());
    if (action === "delete") {
      if (userId === admin.id) return ok({ error: "You cannot delete your own account" }, { status: 400 });
      await prisma.user.delete({ where: { id: userId } });
      await audit({ userId: admin.id, category: "ADMIN", action: "user_deleted", detail: { userId } });
      return ok({ ok: true });
    }
    const role = action === "make_admin" ? "ADMIN" : "USER";
    await prisma.user.update({ where: { id: userId }, data: { role } });
    await audit({ userId: admin.id, category: "ADMIN", action: `user_role_${action}`, detail: { userId, role } });
    return ok({ ok: true });
  });
}
