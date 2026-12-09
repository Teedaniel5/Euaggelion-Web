import { getSessionUser } from "@/server/auth";
import { handle, ok } from "@/server/api";
import { integrationStatus } from "@/server/env";
import { executionBridgeConfigured } from "@/server/execution";

export async function GET() {
  return handle(async () => {
    const user = await getSessionUser();
    if (!user) return ok({ user: null });
    return ok({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        subscription: user.subscription,
      },
      integrations: { ...integrationStatus(), mt5ExecutionBridge: executionBridgeConfigured() ? "metaapi" : "not_configured" },
    });
  });
}
