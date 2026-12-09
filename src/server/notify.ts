import { prisma } from "./db";
import type { NotificationKind } from "../../generated/prisma";

export async function notify(userId: string, kind: NotificationKind, title: string, body: string) {
  try {
    return await prisma.notification.create({ data: { userId, kind, title, body } });
  } catch (error) {
    console.error("[notify] failed", error);
    return null;
  }
}
