import path from 'path';
import Database from 'better-sqlite3';
import { Pool, PoolClient } from 'pg';

export type SqlParam = string | number | boolean | null | Date;

export interface QueryExecutor {
  dialect: 'postgres' | 'sqlite';
  query<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]>;
  queryOne<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T | null>;
  execute(sql: string, params?: SqlParam[]): Promise<{ rowCount: number }>;
}

export interface DbManager extends QueryExecutor {
  transaction<T>(fn: (tx: QueryExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export function isProduction(): boolean {
  return process.env.APP_ENV === 'production' || process.env.NODE_ENV === 'production';
}

function translateToSqlite(sql: string, params: SqlParam[] = []): { sql: string; params: SqlParam[] } {
  const expanded: SqlParam[] = [];
  const translated = sql.replace(/\$(\d+)/g, (_match, indexStr: string) => {
    const idx = Number(indexStr) - 1;
    const val = params[idx];
    if (typeof val === 'boolean') {
      expanded.push(val ? 1 : 0);
    } else if (val instanceof Date) {
      expanded.push(val.toISOString());
    } else {
      expanded.push(val ?? null);
    }
    return '?';
  });
  return { sql: translated, params: expanded };
}

class SqliteExecutor implements QueryExecutor {
  dialect: 'sqlite' = 'sqlite';
  constructor(protected db: Database.Database) {}

  async query<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    const { sql: qSql, params: qParams } = translateToSqlite(sql, params);
    const stmt = this.db.prepare(qSql);
    return stmt.all(...qParams) as T[];
  }

  async queryOne<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T | null> {
    const { sql: qSql, params: qParams } = translateToSqlite(sql, params);
    const stmt = this.db.prepare(qSql);
    const row = stmt.get(...qParams) as T | undefined;
    return row ?? null;
  }

  async execute(sql: string, params: SqlParam[] = []): Promise<{ rowCount: number }> {
    const { sql: qSql, params: qParams } = translateToSqlite(sql, params);
    const stmt = this.db.prepare(qSql);
    const info = stmt.run(...qParams);
    return { rowCount: info.changes };
  }
}

class SqliteDbManager extends SqliteExecutor implements DbManager {
  private txChain: Promise<unknown> = Promise.resolve();

  async transaction<T>(fn: (tx: QueryExecutor) => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      this.db.exec('BEGIN IMMEDIATE');
      try {
        const result = await fn(this);
        this.db.exec('COMMIT');
        return result;
      } catch (err) {
        try {
          this.db.exec('ROLLBACK');
        } catch {
          // ignore rollback error if transaction already closed
        }
        throw err;
      }
    };
    const next = this.txChain.then(run, run);
    this.txChain = next.catch(() => undefined);
    return next;
  }

  async close(): Promise<void> {
    this.db.close();
  }
}

class PostgresExecutor implements QueryExecutor {
  dialect: 'postgres' = 'postgres';
  constructor(protected client: Pool | PoolClient) {}

  async query<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    const res = await this.client.query(sql, params);
    return res.rows as T[];
  }

  async queryOne<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T | null> {
    const res = await this.client.query(sql, params);
    return (res.rows[0] as T | undefined) ?? null;
  }

  async execute(sql: string, params: SqlParam[] = []): Promise<{ rowCount: number }> {
    const res = await this.client.query(sql, params);
    return { rowCount: res.rowCount ?? 0 };
  }
}

class PostgresDbManager extends PostgresExecutor implements DbManager {
  constructor(private pool: Pool) {
    super(pool);
  }

  async transaction<T>(fn: (tx: QueryExecutor) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txExec = new PostgresExecutor(client);
      const result = await fn(txExec);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

let dbInstance: DbManager | null = null;

export function getDb(): DbManager {
  if (dbInstance) {
    return dbInstance;
  }

  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (isProduction() && !databaseUrl) {
    throw new Error(
      'DATABASE_URL is required in production. Refusing to fall back to local SQLite.'
    );
  }

  if (databaseUrl) {
    const useSsl =
      process.env.DATABASE_SSL !== 'false' &&
      !databaseUrl.includes('localhost') &&
      !databaseUrl.includes('127.0.0.1');
    const pool = new Pool({
      connectionString: databaseUrl,
      ssl: useSsl ? { rejectUnauthorized: false } : undefined,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    });
    dbInstance = new PostgresDbManager(pool);
    return dbInstance;
  }

  const dbPath = path.resolve(process.cwd(), 'hotmess.dev.db');
  const sqlite = new Database(dbPath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  dbInstance = new SqliteDbManager(sqlite);
  return dbInstance;
}
