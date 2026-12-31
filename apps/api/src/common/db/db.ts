import pg from 'pg';

export function createPool(
  connectionString = process.env.DATABASE_URL,
): pg.Pool {
  if (!connectionString) {
    throw new Error('DATABASE_URL is not set (copy .env.example to .env)');
  }
  return new pg.Pool({ connectionString });
}

export async function query<T extends pg.QueryResultRow>(
  pool: pg.Pool,
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const result = await pool.query<T>(text, params);
  return result.rows;
}
