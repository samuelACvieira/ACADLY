import assert from 'node:assert/strict'
import { Pool } from 'pg'

const pool = new Pool({
  host: process.env.PGHOST,
  port: Number(process.env.PGPORT || 5432),
  database: process.env.PGDATABASE,
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
})

try {
  const connection = await pool.query(
    'SELECT current_database() AS database, current_user AS username',
  )
  assert.equal(connection.rows[0].database, 'acadly')
  assert.equal(connection.rows[0].username, 'acadly_app')

  const expectedTables = [
    'users', 'disciplines', 'activities', 'study_plans',
    'study_sessions', 'notifications', 'notification_settings', 'study_goals',
  ]
  const tables = await pool.query(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = ANY($1::text[])
      ORDER BY table_name`,
    [expectedTables],
  )
  assert.deepEqual(tables.rows.map((row) => row.table_name), [...expectedTables].sort())

  const expectedForeignKeys = [
    'activities_user_discipline_fk',
    'study_sessions_user_discipline_fk',
    'study_sessions_user_plan_fk',
  ]
  const foreignKeys = await pool.query(
    `SELECT conname FROM pg_constraint
      WHERE contype = 'f' AND conname = ANY($1::text[])
      ORDER BY conname`,
    [expectedForeignKeys],
  )
  assert.deepEqual(foreignKeys.rows.map((row) => row.conname), expectedForeignKeys)

  const expectedIndexes = [
    'disciplines_user_name_idx',
    'activities_user_discipline_idx',
    'activities_user_due_at_idx',
    'study_plans_user_week_start_idx',
    'study_sessions_user_plan_idx',
    'study_sessions_user_discipline_idx',
    'study_sessions_user_planned_start_idx',
    'notifications_user_created_at_idx',
    'notifications_user_unread_idx',
  ]
  const indexes = await pool.query(
    `SELECT indexname FROM pg_indexes
      WHERE schemaname = 'public' AND indexname = ANY($1::text[])
      ORDER BY indexname`,
    [expectedIndexes],
  )
  assert.deepEqual(indexes.rows.map((row) => row.indexname), [...expectedIndexes].sort())

  const planning = await pool.query(`SELECT column_name FROM information_schema.columns
    WHERE table_schema='public' AND table_name='activities'
      AND column_name IN ('activity_type','priority') ORDER BY column_name`)
  assert.deepEqual(planning.rows.map((row) => row.column_name), ['activity_type','priority'])
  const activeSessionIndex = await pool.query(`SELECT indexname FROM pg_indexes
    WHERE schemaname='public' AND indexname='study_sessions_one_active_user_idx'`)
  assert.equal(activeSessionIndex.rowCount, 1)

  console.log('App connection, tables, composite keys, and indexes verified.')
} catch (error) {
  console.error('Database check failed (' + (error.code ?? error.name) + '). No secret was displayed.')
  process.exitCode = 1
} finally {
  await pool.end()
}
