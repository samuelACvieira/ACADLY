import { Client } from 'pg'

const client = new Client({
  host: process.env.PGHOST,
  port: Number(process.env.PGPORT || 5432),
  database: 'postgres',
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
})

try {
  await client.connect()
  const existing = await client.query(
    'SELECT 1 FROM pg_database WHERE datname = $1',
    ['acadly'],
  )

  if (existing.rowCount === 0) {
    await client.query('CREATE DATABASE acadly')
    console.log('Banco acadly criado.')
  } else {
    console.log('Banco acadly já existe; nenhuma alteração necessária.')
  }
} finally {
  await client.end()
}
