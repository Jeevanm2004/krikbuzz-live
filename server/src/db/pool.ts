import pg from 'pg';
import { config } from '../config.js';

const { Pool } = pg;

const isCloudSslUrl =
  /[?&]sslmode=(require|verify-ca|verify-full)/i.test(config.databaseUrl) ||
  process.env.PGSSLMODE === 'require';

export const pool = new Pool({
  connectionString: config.databaseUrl,
  max: 20,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  ...(isCloudSslUrl
    ? { ssl: { rejectUnauthorized: process.env.PGSSL_REJECT_UNAUTHORIZED === 'true' } }
    : {})
});

export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
