import { prisma } from "./db";

type AuditInput = {
  userId?: string | null;
  category:
    | "AUTH"
    | "ACCOUNT"
    | "STRATEGY"
    | "RISK"
    | "AI_COMMAND"
    | "TRADE_PROPOSAL"
    | "TRADE_APPROVAL"
    | "EXECUTION_REQUEST"
    | "BROKER_RESPONSE"
    | "ADMIN"
    | "SUBSCRIPTION"
    | "SYSTEM";
  action: string;
  detail?: Record<string, unknown>;
};

export async function audit(input: AuditInput) {
  try {
    await prisma.auditLog.create({
      data: {
        userId: input.userId ?? null,
        category: input.category,
        action: input.action,
        detail: (input.detail ?? {}) as object,
      },
    });
  } catch (error) {
    console.error("[audit] failed to write audit log", error);
  }
}
