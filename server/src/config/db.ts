import mysql, {
  Pool,
  PoolConnection,
  ResultSetHeader,
  RowDataPacket
} from "mysql2/promise";
import { env } from "./env.js";

let poolInstance: Pool | null = null;

export function createPoolConfig(overrides?: {
  database?: string;
  user?: string;
  password?: string;
  multipleStatements?: boolean;
}): mysql.PoolOptions {
  return {
    host: env.dbHost,
    port: env.dbPort,
    database: overrides?.database ?? env.dbName,
    user: overrides?.user ?? env.dbUser,
    password: overrides?.password ?? env.dbPassword,
    waitForConnections: true,
    connectionLimit: 20,
    queueLimit: 0,
    charset: "utf8mb4",
    timezone: "Z",
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
    decimalNumbers: false,
    multipleStatements: overrides?.multipleStatements ?? false,
    ssl: { rejectUnauthorized: false }
  };
}

export function getPool(): Pool {
  if (!poolInstance) {
    poolInstance = mysql.createPool(createPoolConfig());
  }
  return poolInstance;
}

export async function closePool(): Promise<void> {
  if (poolInstance) {
    const p = poolInstance;
    poolInstance = null;
    await p.end();
  }
}

export type DbConn = PoolConnection | Pool;

export async function queryRows<T extends RowDataPacket = RowDataPacket>(
  conn: DbConn,
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  const [rows] = await conn.query<T[]>(sql, params);
  return rows;
}

export async function queryOne<T extends RowDataPacket = RowDataPacket>(
  conn: DbConn,
  sql: string,
  params: unknown[] = []
): Promise<T | null> {
  const rows = await queryRows<T>(conn, sql, params);
  return rows.length > 0 ? rows[0] : null;
}

export async function execSql(
  conn: DbConn,
  sql: string,
  params: unknown[] = []
): Promise<ResultSetHeader> {
  const [result] = await conn.query<ResultSetHeader>(sql, params);
  return result;
}

function isRetryableDeadlock(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = (err as { errno?: number; code?: string }).errno;
  const strCode = (err as { code?: string }).code;
  return code === 1213 || strCode === "ER_LOCK_DEADLOCK";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withTransaction<T>(
  work: (conn: PoolConnection) => Promise<T>,
  options?: { maxRetries?: number }
): Promise<T> {
  const maxRetries = options?.maxRetries ?? 3;
  let attempt = 0;

  while (true) {
    attempt += 1;
    const conn = await getPool().getConnection();
    try {
      await conn.beginTransaction();
      const result = await work(conn);
      await conn.commit();
      return result;
    } catch (err) {
      try {
        await conn.rollback();
      } catch {
        // ignore rollback error when connection already closed
      }
      if (isRetryableDeadlock(err) && attempt < maxRetries) {
        await sleep(25 * attempt);
        continue;
      }
      throw err;
    } finally {
      conn.release();
    }
  }
}
