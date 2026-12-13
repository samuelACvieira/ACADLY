import { randomBytes } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { Client } from 'pg'

const required = ['PGHOST', 'PGPORT', 'PGUSER', 'PGPASSWORD']
if (required.some((key) => !process.env[key])) {
  throw new Error('Administrative PostgreSQL variables are incomplete.')
}

const admin = {
  host: process.env.PGHOST,
  port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
}
const appPassword = randomBytes(48).toString('base64url')
const client = new Client({ ...admin, database: 'postgres' })

function envValue(value) {
  return '"' + value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r/g, '\\r').replace(/\n/g, '\\n') + '"'
}

try {
  await client.connect()
  const role = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', ['acadly_app'])
  const passwordLiteral = "'" + appPassword + "'"

  if (role.rowCount === 0) {
    await client.query(
      `CREATE ROLE acadly_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD ${passwordLiteral}`,
    )
  } else {
    await client.query(
      `ALTER ROLE acadly_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD ${passwordLiteral}`,
    )
  }

  await client.query('GRANT CONNECT ON DATABASE acadly TO acadly_app')
  await client.end()

  const databaseClient = new Client({ ...admin, database: 'acadly' })
  await databaseClient.connect()
  await databaseClient.query('GRANT USAGE ON SCHEMA public TO acadly_app')
  await databaseClient.query(
    'GRANT SELECT, INSERT, UPDATE, DELETE ON users, disciplines, activities, study_plans, study_sessions, notifications, notification_settings, auth_sessions TO acadly_app',
  )
  await databaseClient.query(
    'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO acadly_app',
  )
  await databaseClient.end()

  const adminEnv = [
    'PGHOST=' + envValue(admin.host),
    'PGPORT=' + envValue(String(admin.port)),
    'PGDATABASE=' + envValue(process.env.PGDATABASE || 'acadly'),
    'PGUSER=' + envValue(admin.user),
    'PGPASSWORD=' + envValue(admin.password),
  ].join('\n') + '\n'

  const appEnv = [
    'PORT=' + envValue(process.env.PORT || '3000'),
    'FRONTEND_ORIGIN=' + envValue(process.env.FRONTEND_ORIGIN || 'http://localhost:5173'),
    'PGHOST=' + envValue(admin.host),
    'PGPORT=' + envValue(String(admin.port)),
    'PGDATABASE=' + envValue(process.env.PGDATABASE || 'acadly'),
    'PGUSER=' + envValue('acadly_app'),
    'PGPASSWORD=' + envValue(appPassword),
  ].join('\n') + '\n'

  await writeFile(new URL('../../.env.admin', import.meta.url), adminEnv, { mode: 0o600 })
  await writeFile(new URL('../../.env', import.meta.url), appEnv, { mode: 0o600 })
  console.log('Runtime role configured. Credentials were not displayed.')
} finally {
  await client.end().catch(() => {})
}
