import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { prisma } from "./db";
import { env } from "./env";
import { randomToken, sha256 } from "./crypto";

const SESSION_COOKIE = "euaggelion_session";
const SESSION_TTL_DAYS = 7;
const secretKey = new TextEncoder().encode(env.authSecret);

export async function hashPassword(password: string) {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, hash: string) {
  return bcrypt.compare(password, hash);
}

export async function createSession(userId: string, userAgent?: string, ip?: string) {
  const raw = randomToken();
  const tokenHash = sha256(raw);
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);

  await prisma.session.create({ data: { userId, tokenHash, userAgent, ip, expiresAt } });

  const jwt = await new SignJWT({ sid: tokenHash, uid: userId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_DAYS}d`)
    .sign(secretKey);

  const store = await cookies();
  store.set(SESSION_COOKIE, jwt, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession() {
  const store = await cookies();
  const jwt = store.get(SESSION_COOKIE)?.value;
  if (jwt) {
    try {
      const { payload } = await jwtVerify(jwt, secretKey);
      if (payload.sid) {
        await prisma.session.deleteMany({ where: { tokenHash: payload.sid as string } });
      }
    } catch {
      /* session already invalid */
    }
  }
  store.delete(SESSION_COOKIE);
}

export async function getSessionUser() {
  const store = await cookies();
  const jwt = store.get(SESSION_COOKIE)?.value;
  if (!jwt) return null;
  try {
    const { payload } = await jwtVerify(jwt, secretKey);
    const sid = payload.sid as string;
    const session = await prisma.session.findUnique({ where: { tokenHash: sid } });
    if (!session || session.expiresAt < new Date()) return null;
    return prisma.user.findUnique({
      where: { id: session.userId },
      include: { subscription: true, riskSettings: true },
    });
  } catch (error) {
    // Never hide infrastructure failures behind a "not signed in" redirect.
    console.error("[auth] session lookup failed:", error instanceof Error ? error.message : error);
    return null;
  }
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function requireUser() {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "Authentication required");
  return user;
}

export async function requireAdmin() {
  const user = await requireUser();
  if (user.role !== "ADMIN") throw new HttpError(403, "Administrator access required");
  return user;
}
