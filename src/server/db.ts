import { PrismaClient } from "../../generated/prisma";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/**
 * Serverless-friendly datasource URL.
 *
 * On Vercel every function instance gets its own process; against Neon's
 * *direct* endpoint each PrismaClient opens its own connections and the
 * endpoint's connection limit is exhausted quickly - auth checks then fail
 * intermittently (e.g. a valid session cookie reads as "no session" and the
 * user is bounced to /login). The standard fix is Neon's PgBouncer pooler:
 * - rewrite the endpoint host to its `-pooler` variant
 * - add pgbouncer=true so Prisma skips prepared statements
 * - cap each instance to a single connection
 */
function serverlessDatasourceUrl(): string | undefined {
  const url = process.env.DATABASE_URL;
  if (!url || !process.env.VERCEL) return undefined;
  if (!/neon\.tech/.test(url) || url.includes("pgbouncer=true")) return url;
  const pooled = url.includes("-pooler")
    ? url
    : url.replace(/^(postgres(?:ql)?:\/\/[^/]+\/)(ep-[a-z0-9]+)\./i, "$1$2-pooler.");
  const sep = pooled.includes("?") ? "&" : "?";
  return `${pooled}${sep}pgbouncer=true&connection_limit=1&pool_timeout=10`;
}

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: ["warn", "error"],
    ...(serverlessDatasourceUrl()
      ? { datasources: { db: { url: serverlessDatasourceUrl() } } }
      : {}),
  });

// Cache in every environment: reusing one client per process is safe and
// avoids exhausting database connections under serverless concurrency.
globalForPrisma.prisma = prisma;
