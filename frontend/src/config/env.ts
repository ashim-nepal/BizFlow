export const env = {
  apiUrl: (import.meta.env.VITE_API_URL || "http://127.0.0.1:8000").replace(/\/$/, ""),
  appName: import.meta.env.VITE_APP_NAME || "BizFlow",
  demoMode: String(import.meta.env.VITE_DEMO_MODE ?? "true").toLowerCase() === "true",
} as const;

export type AppEnv = typeof env;
