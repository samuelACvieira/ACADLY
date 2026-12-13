import { randomBytes } from 'node:crypto'
import { Router } from 'express'
import argon2 from 'argon2'
import { pool } from '../config/database.js'
import { clearSessionCookie, createOpaqueToken, hashToken, requireAuth, requireCsrf, SESSION_TTL_SECONDS, setSessionCookie } from '../middleware/auth.js'
import { createRateLimit } from '../middleware/rate-limit.js'

const router = Router()
const hashOptions = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 }
const dummyHash = await argon2.hash('invalid-login-placeholder', hashOptions)
const registrationLimit = createRateLimit({ windowMs: 60 * 60_000, max: 10 })
const loginLimit = createRateLimit({ windowMs: 15 * 60_000, max: 10 })

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const validEmail = (value) => typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
const validPassword = (value) => typeof value === 'string' && value.length >= 12 && value.length <= 128

async function createSession(client, userId) {
  const sessionToken = createOpaqueToken()
  const csrfToken = randomBytes(32).toString('base64url')
  await client.query(
    `INSERT INTO auth_sessions (user_id, token_hash, csrf_token_hash, expires_at)
     VALUES ($1, $2, $3, now() + ($4 * interval '1 second'))`,
    [userId, hashToken(sessionToken), hashToken(csrfToken), SESSION_TTL_SECONDS],
  )
  return { sessionToken, csrfToken }
}

router.post('/register', registrationLimit, async (req, res) => {
  const body = req.body
  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  if (!isRecord(body) || !name || name.length > 120 || !validEmail(body.email) || !validPassword(body.password)) {
    return res.status(400).json({ error: 'Informe nome, e-mail válido e senha com 12 a 128 caracteres.' })
  }

  const email = body.email.trim().toLowerCase()
  const passwordHash = await argon2.hash(body.password, hashOptions)
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const created = await client.query(
      'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id, name, email',
      [name, email, passwordHash],
    )
    const session = await createSession(client, created.rows[0].id)
    await client.query('COMMIT')
    setSessionCookie(res, session.sessionToken)
    return res.status(201).json({ user: created.rows[0], csrfToken: session.csrfToken })
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
})

router.post('/login', loginLimit, async (req, res) => {
  const body = req.body
  if (!isRecord(body) || !validEmail(body.email) || typeof body.password !== 'string' || body.password.length > 128) {
    return res.status(400).json({ error: 'Credenciais inválidas.' })
  }

  const email = body.email.trim().toLowerCase()
  const result = await pool.query(
    'SELECT id, name, email, password_hash FROM users WHERE email = $1',
    [email],
  )
  const user = result.rows[0]
  const valid = user?.password_hash
    ? await argon2.verify(user.password_hash, body.password)
    : await argon2.verify(dummyHash, body.password)

  if (!user || !user.password_hash || !valid) {
    return res.status(401).json({ error: 'E-mail ou senha inválidos.' })
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const session = await createSession(client, user.id)
    await client.query('COMMIT')
    setSessionCookie(res, session.sessionToken)
    return res.json({ user: { id: user.id, name: user.name, email: user.email }, csrfToken: session.csrfToken })
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
})

router.get('/me', requireAuth, async (req, res) => {
  const csrfToken = randomBytes(32).toString('base64url')
  await pool.query(
    'UPDATE auth_sessions SET csrf_token_hash = $1 WHERE id = $2 AND user_id = $3',
    [hashToken(csrfToken), req.auth.sessionId, req.auth.userId],
  )
  return res.json({ user: req.user, csrfToken })
})

router.patch('/me', requireAuth, requireCsrf, async (req, res) => {
  if (!isRecord(req.body)) return res.status(400).json({ error: 'Corpo inválido.' })
  const keys = Object.keys(req.body)
  if (!keys.length || keys.some((key) => !['name', 'email'].includes(key))) {
    return res.status(400).json({ error: 'Campos permitidos: name e email.' })
  }

  let name = null
  let email = null
  if ('name' in req.body) {
    name = typeof req.body.name === 'string' ? req.body.name.trim() : ''
    if (!name || name.length > 120) return res.status(400).json({ error: 'Nome inválido.' })
  }
  if ('email' in req.body) {
    if (!validEmail(req.body.email)) return res.status(400).json({ error: 'E-mail inválido.' })
    email = req.body.email.trim().toLowerCase()
  }

  const result = await pool.query(
    `UPDATE users
        SET name = COALESCE($1, name), email = COALESCE($2, email), updated_at = now()
      WHERE id = $3
      RETURNING id, name, email`,
    [name, email, req.auth.userId],
  )
  return res.json({ user: result.rows[0] })
})

router.patch('/password', requireAuth, requireCsrf, async (req, res) => {
  const { current_password: currentPassword, new_password: newPassword } = req.body ?? {}
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || !validPassword(newPassword)) {
    return res.status(400).json({ error: 'Informe a senha atual e uma nova senha com pelo menos 12 caracteres.' })
  }
  const result = await pool.query('SELECT password_hash FROM users WHERE id=$1', [req.auth.userId])
  if (!result.rows[0]?.password_hash || !await argon2.verify(result.rows[0].password_hash, currentPassword)) {
    return res.status(401).json({ error: 'A senha atual não confere.' })
  }
  const passwordHash = await argon2.hash(newPassword, hashOptions)
  await pool.query('UPDATE users SET password_hash=$1,updated_at=now() WHERE id=$2', [passwordHash,req.auth.userId])
  await pool.query('UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1 AND id<>$2 AND revoked_at IS NULL', [req.auth.userId,req.auth.sessionId])
  return res.json({ message: 'Senha atualizada. As outras sessões foram encerradas.' })
})

router.post('/logout', requireAuth, requireCsrf, async (req, res) => {
  await pool.query(
    'UPDATE auth_sessions SET revoked_at = now() WHERE id = $1 AND user_id = $2',
    [req.auth.sessionId, req.auth.userId],
  )
  clearSessionCookie(res)
  return res.status(204).end()
})

export default router
