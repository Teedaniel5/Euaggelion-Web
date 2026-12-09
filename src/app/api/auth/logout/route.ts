import { destroySession, getSessionUser } from "@/server/auth";
import { handle, ok } from "@/server/api";
import { audit } from "@/server/audit";

export async function POST() {
  return handle(async () => {
    const user = await getSessionUser();
    await destroySession();
    if (user) await audit({ userId: user.id, category: "AUTH", action: "logout", detail: {} });
    return ok({ ok: true });
  });
}
