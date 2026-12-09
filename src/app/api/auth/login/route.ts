import { z } from "zod";
import { prisma } from "@/server/db";
import { verifyPassword, createSession } from "@/server/auth";
import { handle, ok } from "@/server/api";
import { audit } from "@/server/audit";
import { ensureRiskSettings } from "@/server/risk";

const schema = z.object({ email: z.string().email(), password: z.string().min(1) });

export async function POST(req: Request) {
  return handle(async () => {
    const body = schema.parse(await req.json());
    const user = await prisma.user.findUnique({ where: { email: body.email.toLowerCase() } });
    if (!user || !(await verifyPassword(body.password, user.passwordHash))) {
      await audit({ category: "AUTH", action: "login_failed", detail: { email: body.email } });
      return ok({ error: "Invalid email or password" }, { status: 401 });
    }
    await ensureRiskSettings(user.id);
    await createSession(user.id, req.headers.get("user-agent") ?? undefined);
    await audit({ userId: user.id, category: "AUTH", action: "login", detail: {} });
    return ok({ user: { id: user.id, email: user.email, name: user.name, role: user.role } });
  });
}
