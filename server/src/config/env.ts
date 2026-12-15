import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, "../../..");

dotenv.config({ path: path.join(REPO_ROOT, ".env") });

function parseBool(v: string | undefined, fallback: boolean): boolean {
  if (v === undefined) return fallback;
  return v.toLowerCase() === "true" || v === "1";
}

function parseIntEnv(v: string | undefined, fallback: number): number {
  if (!v) return fallback;
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : fallback;
}

const nodeEnv = process.env.NODE_ENV || "development";
const isTest = nodeEnv === "test" || process.env.TARGET_DB === "test";

export const env = {
  nodeEnv,
  isProd: nodeEnv === "production",
  isTest,
  port: parseIntEnv(process.env.PORT, 3001),
  appOrigin: process.env.APP_ORIGIN || "http://localhost:5173",
  trustProxy: parseBool(process.env.TRUST_PROXY, false),

  dbHost: process.env.DB_HOST || "127.0.0.1",
  dbPort: parseIntEnv(process.env.DB_PORT, 3306),
  dbName: isTest
    ? process.env.TEST_DB_NAME || "omon_omon_test"
    : process.env.DB_NAME || "omon_omon_dev",
  dbUser: process.env.DB_USER || "omon_app",
  dbPassword: process.env.DB_PASSWORD || "omon_app_dev_only",

  dbMigrateUser: process.env.DB_MIGRATE_USER || "omon_migrator",
  dbMigratePassword: process.env.DB_MIGRATE_PASSWORD || "omon_migrator_dev_only",

  sessionSecret:
    process.env.SESSION_SECRET ||
    "dev_local_session_secret_do_not_use_in_production_64chars_ok",
  sessionTtlHours: parseIntEnv(process.env.SESSION_TTL_HOURS, 12),
  cookieSecure: parseBool(process.env.COOKIE_SECURE, nodeEnv === "production"),

  storageDir: path.resolve(
    REPO_ROOT,
    process.env.STORAGE_DIR || "./storage/private"
  ),
  maxUploadBytes: parseIntEnv(process.env.MAX_UPLOAD_BYTES, 5 * 1024 * 1024),

  qrisProvider: process.env.QRIS_PROVIDER || "simulated",
  qrisWebhookSecret:
    process.env.QRIS_WEBHOOK_SECRET || "dev_simulated_qris_webhook_secret_key",
  qrisMerchantId: process.env.QRIS_MERCHANT_ID || "OMON-OMON-SIM-001",
  qrisProductionEnabled: parseBool(process.env.QRIS_PRODUCTION_ENABLED, false)
};
