export const env = {
  authSecret: process.env.AUTH_SECRET || "euaggelion-dev-secret-change-me",
  encryptionKey: process.env.ENCRYPTION_KEY || "",
  derivAppId: process.env.DERIV_APP_ID || "1089",
  derivEndpoint: process.env.DERIV_API_ENDPOINT || "wss://ws.derivws.com/websockets/v3",
  mistralApiKey: process.env.MISTRAL_API_KEY || "",
  mistralModel: process.env.MISTRAL_MODEL || "mistral-large-latest",
  adminEmails: (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean),
  mt5BridgeProvider: process.env.MT5_BRIDGE_PROVIDER || "",
  metaapiToken: process.env.METAAPI_TOKEN || "",
  metaapiAccountId: process.env.METAAPI_ACCOUNT_ID || "",
};

export const integrationStatus = () => ({
  database: Boolean(process.env.DATABASE_URL),
  derivApi: Boolean(env.derivAppId),
  aiProvider: Boolean(env.mistralApiKey),
  mt5ExecutionBridge:
    env.mt5BridgeProvider === "metaapi" && Boolean(env.metaapiToken) ? "metaapi" : "not_configured",
  payments: "not_configured",
});
