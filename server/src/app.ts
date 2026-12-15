import fs from "node:fs";
import path from "node:path";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { RowDataPacket } from "mysql2/promise";
import { getPool, queryOne } from "./config/db.js";
import { env, REPO_ROOT } from "./config/env.js";
import { errorHandlerMiddleware, requestContextMiddleware } from "./middleware/requestContext.js";
import { approvalsRouter } from "./modules/approvals/approvals.routes.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { catalogRouter } from "./modules/catalog/catalog.routes.js";
import { financeRouter } from "./modules/finance/finance.routes.js";
import { inventoryRouter } from "./modules/inventory/inventory.routes.js";
import { kitchenRouter } from "./modules/kitchen/kitchen.routes.js";
import { ordersRouter } from "./modules/orders/orders.routes.js";
import { paymentsRouter } from "./modules/payments/payments.routes.js";
import { qrisRouter } from "./modules/qris/qris.routes.js";
import { recipesRouter } from "./modules/recipes/recipes.routes.js";
import { reportsRouter } from "./modules/reports/reports.routes.js";
import { settingsRouter } from "./modules/settings/settings.routes.js";
import { shiftsRouter } from "./modules/shifts/shifts.routes.js";

export function createApp() {
  const app = express();

  if (env.trustProxy) {
    app.set("trust proxy", 1);
  }

  app.use(
    helmet({
      contentSecurityPolicy: false
    })
  );

  app.use(
    cors({
      origin: env.appOrigin,
      credentials: true
    })
  );

  app.use(requestContextMiddleware);
  app.use(express.json({ limit: "2mb" }));
  app.use(cookieParser());

  // Safe health check endpoint (Section 10 — exposes zero sensitive info)
  app.get("/api/v1/health", async (_req, res) => {
    try {
      const row = await queryOne<RowDataPacket>(getPool(), "SELECT 1 AS ok");
      res.json({
        status: row ? "ok" : "degraded",
        database: row ? "connected" : "error",
        qris_mode: env.qrisProductionEnabled ? "production" : "simulated",
        timezone: "Asia/Jakarta"
      });
    } catch {
      res.status(503).json({ status: "error", database: "disconnected" });
    }
  });

  // Mount all modular REST API routes under /api/v1
  const api = express.Router();
  api.use(authRouter);
  api.use(settingsRouter);
  api.use(catalogRouter);
  api.use(recipesRouter);
  api.use(shiftsRouter);
  api.use(ordersRouter);
  api.use(kitchenRouter);
  api.use(paymentsRouter);
  api.use(qrisRouter);
  api.use(inventoryRouter);
  api.use(financeRouter);
  api.use(approvalsRouter);
  api.use(reportsRouter);

  app.use("/api/v1", api);

  // Serve built frontend bundle on the same domain in production/unified mode (Section 2)
  const clientDist = path.join(REPO_ROOT, "client", "dist");
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api/")) return next();
      res.sendFile(path.join(clientDist, "index.html"));
    });
  }

  app.use(errorHandlerMiddleware);
  return app;
}
