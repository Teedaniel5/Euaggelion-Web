import { z } from "zod";
import { requireUser } from "@/server/auth";
import { handle, ok } from "@/server/api";
import { approveAndExecute } from "@/server/trading";
import { prisma } from "@/server/db";

export async function GET() {
  return handle(async () => {
    const user = await requireUser();
    const proposals = await prisma.tradeProposal.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    return ok({ proposals });
  });
}

const schema = z.object({ proposalId: z.string(), action: z.enum(["approve", "reject"]) });

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireUser();
    const { proposalId, action } = schema.parse(await req.json());
    if (action === "reject") {
      const proposal = await prisma.tradeProposal.findFirst({ where: { id: proposalId, userId: user.id } });
      if (!proposal) return ok({ error: "Proposal not found" }, { status: 404 });
      if (proposal.status !== "PENDING") return ok({ error: `Proposal is already ${proposal.status.toLowerCase()}` }, { status: 400 });
      await prisma.tradeProposal.update({ where: { id: proposalId }, data: { status: "REJECTED", decidedAt: new Date(), rejectionReason: "Rejected by user" } });
      return ok({ ok: true, message: "Proposal rejected." });
    }
    const result = await approveAndExecute(proposalId, user.id);
    return ok(result);
  });
}
