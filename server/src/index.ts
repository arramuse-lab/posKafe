import { createApp } from "./app.js";
import { closePool } from "./config/db.js";
import { env } from "./config/env.js";

const app = createApp();

const server = app.listen(env.port, () => {
  console.log(
    `[server] Omon Omon POS API aktif di http://127.0.0.1:${env.port} (env=${env.nodeEnv}, db=${env.dbName}, qris=${env.qrisProvider})`
  );
});

async function shutdown(signal: string) {
  console.log(`[server] Menerima ${signal}, menutup koneksi dengan aman...`);
  server.close(async () => {
    await closePool();
    process.exit(0);
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
