import { z } from "zod";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { handle, ok } from "@/server/api";
import { runAgent, type ChatMessage } from "@/server/ai/agent";
import { aiConfig } from "@/server/env";
import { audit } from "@/server/audit";

export async function GET() {
  return handle(async () => {
    const user = await requireUser();
    const conversation = await prisma.aiConversation.findFirst({
      where: { userId: user.id },
      orderBy: { updatedAt: "desc" },
      include: { messages: { orderBy: { createdAt: "asc" }, take: 100 } },
    });
    return ok({ conversation, providerConfigured: Boolean(aiConfig()) });
  });
}

const schema = z.object({ message: z.string().min(1).max(4000) });

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireUser();
    const { message } = schema.parse(await req.json());

    let conversation = await prisma.aiConversation.findFirst({
      where: { userId: user.id },
      orderBy: { updatedAt: "desc" },
    });
    if (!conversation) {
      conversation = await prisma.aiConversation.create({
        data: { userId: user.id, title: message.slice(0, 60) },
      });
    }

    await prisma.aiMessage.create({ data: { conversationId: conversation.id, role: "user", content: message } });
    await audit({ userId: user.id, category: "AI_COMMAND", action: "user_message", detail: { length: message.length } });

    // Take the LATEST messages (desc + reverse) — asc+take would return the
    // oldest window once the conversation grows, dropping the user's new
    // message entirely and ending the request on a model turn (Gemini 400).
    const prior = await prisma.aiMessage.findMany({
      where: { conversationId: conversation.id },
      orderBy: { createdAt: "desc" },
      take: 20,
    });
    prior.reverse();
    const history: ChatMessage[] = prior.map((m) => ({ role: m.role as ChatMessage["role"], content: m.content }));

    const reply = await runAgent({ userId: user.id, email: user.email }, history);

    const saved = await prisma.aiMessage.create({
      data: {
        conversationId: conversation.id,
        role: "assistant",
        content: reply.content,
        meta: { provider: reply.provider, toolCalls: reply.toolCalls } as object,
      },
    });
    await prisma.aiConversation.update({ where: { id: conversation.id }, data: { updatedAt: new Date() } });

    return ok({ reply: saved, provider: reply.provider, toolCalls: reply.toolCalls });
  });
}
