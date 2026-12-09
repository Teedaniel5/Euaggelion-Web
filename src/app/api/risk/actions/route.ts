import { z } from "zod";
import { prisma } from "@/server/db";
import { requireUser } from "@/server/auth";
import { handle, ok } from "@/server/api";
import { ensureRiskSettings } from "@/server/risk";
import { audit } from "@/server/audit";
import { notify } from "@/server/notify";
import { planFor } from "@/server/plans";
import { closeAiTrades } from "@/server/trading";

const schema = z.object({
  action: z.enum(["emergency_stop", "resume", "pause", "close_all", "set_mode", "confirm_full_automation"]),
  operatingMode: z.enum(["ANALYSIS", "SEMI_AUTOMATIC", "FULLY_AUTOMATIC"]).optional(),
});

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireUser();
    const { action, operatingMode } = schema.parse(await req.json());
    await ensureRiskSettings(user.id);
    const plan = planFor(user.subscription?.tier);

    if (action === "emergency_stop") {
      await prisma.riskSettings.update({ where: { userId: user.id }, data: { emergencyStop: true, tradingPaused: true } });
      await audit({ userId: user.id, category: "RISK", action: "emergency_stop_activated", detail: {} });
      await notify(user.id, "AI_PAUSED", "Emergency stop activated", "All AI trading halted. Close AI positions if needed.");
      return ok({ ok: true, message: "Emergency stop activated. AI trading is fully halted." });
    }
    if (action === "resume") {
      await prisma.riskSettings.update({ where: { userId: user.id }, data: { emergencyStop: false, tradingPaused: false } });
      await audit({ userId: user.id, category: "RISK", action: "trading_resumed", detail: {} });
      return ok({ ok: true, message: "Trading resumed, subject to your risk limits." });
    }
    if (action === "pause") {
      await prisma.riskSettings.update({ where: { userId: user.id }, data: { tradingPaused: true } });
      await audit({ userId: user.id, category: "RISK", action: "trading_paused", detail: {} });
      await notify(user.id, "AI_PAUSED", "AI trading paused", "New AI trade openings are halted until you resume.");
      return ok({ ok: true, message: "AI trading paused." });
    }
    if (action === "close_all") {
      const results = await closeAiTrades(user.id);
      return ok({ ok: true, message: `Processed ${results.length} open position(s).`, results });
    }
    if (action === "set_mode") {
      if (!operatingMode) return ok({ error: "operatingMode is required" }, { status: 400 });
      if (operatingMode === "SEMI_AUTOMATIC" && !plan.semiAuto) {
        return ok({ error: "Semi-automatic mode requires a Basic plan or higher", upgradeRequired: true }, { status: 402 });
      }
      if (operatingMode === "FULLY_AUTOMATIC" && !plan.fullAuto) {
        return ok({ error: "Fully automatic mode requires a Professional plan or higher", upgradeRequired: true }, { status: 402 });
      }
      if (operatingMode === "FULLY_AUTOMATIC") {
        return ok({ error: "Fully automatic mode requires an explicit confirmation step", confirmRequired: true }, { status: 428 });
      }
      const settings = await prisma.riskSettings.update({ where: { userId: user.id }, data: { operatingMode } });
      await audit({ userId: user.id, category: "RISK", action: "operating_mode_changed", detail: { operatingMode } });
      return ok({ settings });
    }
    if (action === "confirm_full_automation") {
      if (!plan.fullAuto) {
        return ok({ error: "Fully automatic mode requires a Professional plan or higher", upgradeRequired: true }, { status: 402 });
      }
      const settings = await prisma.riskSettings.update({
        where: { userId: user.id },
        data: { operatingMode: "FULLY_AUTOMATIC", fullAutomationConfirmedAt: new Date() },
      });
      await audit({ userId: user.id, category: "RISK", action: "full_automation_confirmed", detail: {} });
      await notify(user.id, "SYSTEM", "Fully automatic mode enabled", "The AI may now execute trades automatically within your risk limits.");
      return ok({ settings });
    }
    return ok({ error: "Unknown action" }, { status: 400 });
  });
}
