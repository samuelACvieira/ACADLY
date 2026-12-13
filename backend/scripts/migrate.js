import { readFile } from 'node:fs/promises'
import { Pool } from 'pg'

const pool = new Pool({
  host: process.env.PGHOST,
  port: Number(process.env.PGPORT || 5432),
  database: process.env.PGDATABASE,
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
})

const migrations = [
  { version: '001_initial_schema', file: '001_initial_schema.sql' },
  { version: '002_authentication_sessions', file: '002_authentication_sessions.sql' },
  { version: '003_academic_planning', file: '003_academic_planning.sql' },
]

try {
  for (const migration of migrations) {
    const sql = await readFile(
      new URL(`../../database/migrations/${migration.file}`, import.meta.url),
      'utf8',
    )
    const client = await pool.connect()

    try {
      await client.query('BEGIN')
      await client.query(
        'CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
      )
      const applied = await client.query(
        'SELECT 1 FROM schema_migrations WHERE version = $1',
        [migration.version],
      )

      if (applied.rowCount === 0) {
        await client.query(sql)
        await client.query(
          'INSERT INTO schema_migrations (version) VALUES ($1)',
          [migration.version],
        )
        console.log(`Migration applied: ${migration.version}`)
      }

      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }
} finally {
  await pool.end()
}
