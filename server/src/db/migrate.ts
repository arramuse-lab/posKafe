import fs from "node:fs";
import path from "node:path";
import mysql, { RowDataPacket } from "mysql2/promise";
import { env, REPO_ROOT } from "../config/env.js";
import { sha256Hex } from "../utils/crypto.js";

export async function runMigrations(targetDbName?: string): Promise<void> {
  const database = targetDbName ?? env.dbName;
  const migrationsDir = path.join(REPO_ROOT, "db", "migrations");

  const conn = await mysql.createConnection({
    host: env.dbHost,
    port: env.dbPort,
    database,
    user: env.dbMigrateUser,
    password: env.dbMigratePassword,
    charset: "utf8mb4",
    timezone: "Z",
    multipleStatements: true,
    ssl: { rejectUnauthorized: false }
  });

  try {
    const [modeRows] = await conn.query<RowDataPacket[]>("SELECT @@sql_mode AS sql_mode, VERSION() AS version");
    const sqlMode = String(modeRows[0]?.sql_mode ?? "");
    if (!sqlMode.includes("STRICT_TRANS_TABLES")) {
      throw new Error(`MySQL strict mode tidak aktif: ${sqlMode}`);
    }

    await conn.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        version VARCHAR(128) NOT NULL,
        checksum CHAR(64) NOT NULL,
        applied_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        PRIMARY KEY (id),
        UNIQUE KEY uq_schema_migrations_version (version)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
    `);

    const [appliedRows] = await conn.query<RowDataPacket[]>(
      "SELECT version, checksum FROM schema_migrations ORDER BY version ASC"
    );
    const appliedMap = new Map<string, string>();
    for (const r of appliedRows) {
      appliedMap.set(String(r.version), String(r.checksum));
    }

    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    for (const file of files) {
      const fullPath = path.join(migrationsDir, file);
      const sql = fs.readFileSync(fullPath, "utf8");
      const checksum = sha256Hex(sql);

      if (appliedMap.has(file)) {
        if (appliedMap.get(file) !== checksum) {
          throw new Error(
            `Checksum migrasi berubah untuk ${file}. Buat migrasi baru daripada mengubah migrasi lama.`
          );
        }
        continue;
      }

      console.log(`[migrate] Menerapkan ${file} ke database ${database}...`);
      await conn.query(sql);
      await conn.query(
        "INSERT INTO schema_migrations (version, checksum) VALUES (?, ?)",
        [file, checksum]
      );
      console.log(`[migrate] Selesai ${file}`);
    }
  } finally {
    await conn.end();
  }
}

export async function resetTestDatabase(databaseName: string): Promise<void> {
  if (!databaseName.endsWith("_test")) {
    throw new Error(`Penolakan keamanan: reset hanya diizinkan pada database *_test, bukan ${databaseName}`);
  }
  const conn = await mysql.createConnection({
    host: env.dbHost,
    port: env.dbPort,
    user: env.dbMigrateUser,
    password: env.dbMigratePassword,
    charset: "utf8mb4",
    multipleStatements: true,
    ssl: { rejectUnauthorized: false }
  });
  try {
    await conn.query(`DROP DATABASE IF EXISTS \`${databaseName}\`;`);
    await conn.query(
      `CREATE DATABASE \`${databaseName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;`
    );
  } finally {
    await conn.end();
  }
  await runMigrations(databaseName);
}

const isCli =
  process.argv[1] &&
  path.resolve(process.argv[1]).endsWith(path.join("db", "migrate.ts"));

if (isCli) {
  runMigrations()
    .then(() => {
      console.log(`[migrate] Semua migrasi berhasil diterapkan pada ${env.dbName}.`);
      process.exit(0);
    })
    .catch((err) => {
      console.error("[migrate] Gagal:", err);
      process.exit(1);
    });
}
