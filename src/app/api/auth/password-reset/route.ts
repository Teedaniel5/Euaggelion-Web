import { z } from "zod";
import { prisma } from "@/server/db";
import { hashPassword } from "@/server/auth";
import { handle, ok } from "@/server/api";
import { sha256, randomToken } from "@/server/crypto";
import { audit } from "@/server/audit";

const requestSchema = z.object({ email: z.string().email() });

export async function POST(req: Request) {
  return handle(async () => {
    const { email } = requestSchema.parse(await req.json());
    const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (user) {
      const raw = randomToken();
      await prisma.passwordReset.create({
        data: { userId: user.id, tokenHash: sha256(raw), expiresAt: new Date(Date.now() + 60 * 60 * 1000) },
      });
      await audit({ userId: user.id, category: "AUTH", action: "password_reset_requested", detail: {} });
      return ok({
        ok: true,
        message: "Reset link generated. Email delivery is not configured on this deployment, so no email was sent.",
        deliveryConfigured: false,
      });
    }
    return ok({ ok: true, message: "If that email exists, a reset link has been generated.", deliveryConfigured: false });
  });
}

const confirmSchema = z.object({ token: z.string().min(10), password: z.string().min(8) });

export async function PUT(req: Request) {
  return handle(async () => {
    const { token, password } = confirmSchema.parse(await req.json());
    const reset = await prisma.passwordReset.findUnique({ where: { tokenHash: sha256(token) } });
    if (!reset || reset.usedAt || reset.expiresAt < new Date()) {
      return ok({ error: "Reset link is invalid or has expired" }, { status: 400 });
    }
    await prisma.user.update({ where: { id: reset.userId }, data: { passwordHash: await hashPassword(password) } });
    await prisma.passwordReset.update({ where: { id: reset.id }, data: { usedAt: new Date() } });
    await prisma.session.deleteMany({ where: { userId: reset.userId } });
    await audit({ userId: reset.userId, category: "AUTH", action: "password_reset_completed", detail: {} });
    return ok({ ok: true });
  });
}
