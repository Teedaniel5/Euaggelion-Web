export const env = {
  authSecret: process.env.AUTH_SECRET || "euaggelion-dev-secret-change-me",
  encryptionKey: process.env.ENCRYPTION_KEY || "",
  derivAppId: process.env.DERIV_APP_ID || "1089",
  derivEndpoint: process.env.DERIV_API_ENDPOINT || "wss://api.derivws.com/trading/v1/options/ws/public",
  derivApiBase: process.env.DERIV_API_BASE || "https://api.derivws.com",
  mistralApiKey: process.env.MISTRAL_API_KEY || "",
  mistralModel: process.env.MISTRAL_MODEL || "mistral-large-latest",
  geminiApiKey: process.env.GEMINI_API_KEY || "",
  aiProvider: (process.env.AI_PROVIDER || (process.env.GEMINI_API_KEY ? "google" : "mistral")) as "google" | "mistral",
  aiModel: process.env.AI_MODEL || "",
  adminEmails: (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean),
  // METAAPI_TOKEN alone is enough to activate the MetaApi bridge (per-account
  // provisioning); MT5_BRIDGE_PROVIDER stays as an explicit override.
  mt5BridgeProvider:
    process.env.MT5_BRIDGE_PROVIDER || (process.env.METAAPI_TOKEN ? "metaapi" : ""),
  metaapiToken: process.env.METAAPI_TOKEN || "",
  metaapiAccountId: process.env.METAAPI_ACCOUNT_ID || "",
  // Transactional email (Resend). Required for password-reset emails.
  resendApiKey: process.env.RESEND_API_KEY || "",
  emailFrom: process.env.EMAIL_FROM || "Euaggelion <onboarding@resend.dev>",
  // Public origin used inside emails; falls back to the request origin.
  appUrl: (process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/$/, ""),
};

export const integrationStatus = () => ({
  database: Boolean(process.env.DATABASE_URL),
  derivApi: Boolean(env.derivAppId),
  aiProvider: Boolean(aiConfig()),
  mt5ExecutionBridge:
    env.mt5BridgeProvider === "metaapi" && Boolean(env.metaapiToken) ? "metaapi" : "not_configured",
  emailDelivery: env.resendApiKey ? "resend" : "not_configured",
  payments: "not_configured",
});

export function aiConfig() {
  // Resolve the provider from whatever key is actually usable, so a stray or
  // stale AI_PROVIDER env var can never silently disable the AI layer.
  const googleUsable = Boolean(env.geminiApiKey);
  const mistralUsable = Boolean(env.mistralApiKey);
  const wantGoogle = env.aiProvider === "google" || (!env.mistralApiKey && googleUsable) || (!googleUsable && !mistralUsable && env.aiProvider !== "mistral");
  if (wantGoogle && googleUsable) {
    return {
      provider: "google" as const,
      url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
      key: env.geminiApiKey,
      model: env.aiModel || "gemini-3.5-flash-lite",
    };
  }
  if (!wantGoogle && mistralUsable) {
    return {
      provider: "mistral" as const,
      url: "https://api.mistral.ai/v1/chat/completions",
      key: env.mistralApiKey,
      model: env.aiModel || env.mistralModel,
    };
  }
  // Provider override asked for a provider whose key is missing — fall back to
  // any usable key instead of disabling the AI entirely.
  if (googleUsable) {
    return {
      provider: "google" as const,
      url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
      key: env.geminiApiKey,
      model: env.aiModel || "gemini-3.5-flash-lite",
    };
  }
  return null;
}
