import { prisma } from "@/server/db";
import { requireAdmin } from "@/server/auth";
import { handle, ok } from "@/server/api";

export async function GET(req: Request) {
  return handle(async () => {
    await requireAdmin();
    const url = new URL(req.url);
    const category = url.searchParams.get("category");
    const logs = await prisma.auditLog.findMany({
      where: category ? { category } : undefined,
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { user: { select: { email: true } } },
    });
    const [errorCount, userCount, activeStrategies] = await Promise.all([
      prisma.auditLog.count({ where: { category: "BROKER_RESPONSE", action: { contains: "error" } } }),
      prisma.user.count(),
      prisma.strategy.count({ where: { enabled: true } }),
    ]);
    return ok({ logs, stats: { errorCount, userCount, activeStrategies } });
  });
}
