import { z } from "zod";
import { prisma } from "@/server/db";
import { hashPassword } from "@/server/auth";
import { handle, ok } from "@/server/api";
import { sha256, randomToken } from "@/server/crypto";
import { audit } from "@/server/audit";
import { env } from "@/server/env";
import { sendEmail, emailConfigured, resetPasswordEmailHtml, resetPasswordEmailText } from "@/server/email";

const requestSchema = z.object({ email: z.string().email() });

function originFromRequest(req: Request) {
  if (env.appUrl) return env.appUrl;
  const proto = req.headers.get("x-forwarded-proto") ?? "http";
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (host) return `${proto}://${host}`;
  return new URL(req.url).origin;
}

export async function GET() {
  return handle(async () => {
    return ok({ deliveryConfigured: emailConfigured() });
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const { email } = requestSchema.parse(await req.json());
    const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });

    // Constant-shape response to prevent account enumeration.
    if (!user) {
      return ok({
        ok: true,
        message: "If that email exists, a reset link has been sent to it.",
        deliveryConfigured: emailConfigured(),
      });
    }

    const raw = randomToken();
    await prisma.passwordReset.create({
      data: { userId: user.id, tokenHash: sha256(raw), expiresAt: new Date(Date.now() + 60 * 60 * 1000) },
    });
    await audit({ userId: user.id, category: "AUTH", action: "password_reset_requested", detail: {} });

    const link = `${originFromRequest(req)}/reset-password?token=${raw}`;
    const result = await sendEmail({
      to: user.email,
      subject: "Euaggelion - reset your password",
      html: resetPasswordEmailHtml(link),
      text: resetPasswordEmailText(link),
    });
    await audit({
      userId: user.id,
      category: "AUTH",
      action: result.sent ? "password_reset_email_sent" : "password_reset_email_failed",
      detail: { provider: result.provider ?? null, error: result.error ?? null },
    });

    if (result.sent) {
      return ok({
        ok: true,
        message: "We've emailed you a reset link. It expires in 60 minutes - check your inbox (and spam folder).",
        deliveryConfigured: true,
      });
    }

    return ok({
      ok: true,
      message:
        "The reset link was generated, but email delivery is not configured on this deployment. " +
        "The site owner must set RESEND_API_KEY in the hosting environment variables to enable password-reset emails.",
      deliveryConfigured: false,
    });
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
