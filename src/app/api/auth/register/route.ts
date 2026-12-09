import { z } from "zod";
import { prisma } from "@/server/db";
import { hashPassword, createSession } from "@/server/auth";
import { handle, ok } from "@/server/api";
import { audit } from "@/server/audit";
import { ensureRiskSettings } from "@/server/risk";
import { env } from "@/server/env";

const schema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email().max(200),
  password: z.string().min(8).max(200),
});

export async function POST(req: Request) {
  return handle(async () => {
    const body = schema.parse(await req.json());
    const email = body.email.toLowerCase();
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) return ok({ error: "An account with this email already exists" }, { status: 409 });

    const isAdmin = env.adminEmails.includes(email) || (await prisma.user.count()) === 0;
    const user = await prisma.user.create({
      data: {
        email,
        name: body.name,
        passwordHash: await hashPassword(body.password),
        role: isAdmin ? "ADMIN" : "USER",
        subscription: {
          create: {
            tier: "FREE_TRIAL",
            status: "TRIALING",
            trialEndsAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
          },
        },
      },
    });
    await ensureRiskSettings(user.id);
    await createSession(user.id, req.headers.get("user-agent") ?? undefined);
    await audit({ userId: user.id, category: "AUTH", action: "register", detail: { email } });
    return ok({ user: { id: user.id, email: user.email, name: user.name, role: user.role } });
  });
}
