import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { pool } from '../config/database.js'

export const SESSION_COOKIE = 'acadly_session'
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7

export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

export function createOpaqueToken() {
  return randomBytes(32).toString('base64url')
}

function readCookie(header, name) {
  for (const part of (header || '').split(';')) {
    const separator = part.indexOf('=')
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue
    try {
      return decodeURIComponent(part.slice(separator + 1).trim())
    } catch {
      return null
    }
  }
  return null
}

function constantTimeHashMatch(token, expectedHash) {
  if (!token || !expectedHash) return false
  const actual = Buffer.from(hashToken(token), 'hex')
  const expected = Buffer.from(expectedHash, 'hex')
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

export function setSessionCookie(res, token) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : ''
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/api/v1; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}${secure}`,
  )
}

export function clearSessionCookie(res) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : ''
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=; Path=/api/v1; HttpOnly; SameSite=Lax; Max-Age=0${secure}`,
  )
}

export async function requireAuth(req, res, next) {
  const token = readCookie(req.headers.cookie, SESSION_COOKIE)
  if (!token) return res.status(401).json({ error: 'Authentication required.' })

  const result = await pool.query(
    `SELECT s.id AS session_id, s.user_id, s.csrf_token_hash,
            u.name, u.email
       FROM auth_sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1
        AND s.revoked_at IS NULL
        AND s.expires_at > now()`,
    [hashToken(token)],
  )

  if (result.rowCount === 0) {
    clearSessionCookie(res)
    return res.status(401).json({ error: 'Session is invalid or expired.' })
  }

  req.auth = {
    sessionId: result.rows[0].session_id,
    userId: result.rows[0].user_id,
    csrfTokenHash: result.rows[0].csrf_token_hash,
  }
  req.user = {
    id: result.rows[0].user_id,
    name: result.rows[0].name,
    email: result.rows[0].email,
  }
  next()
}

export function requireCsrf(req, res, next) {
  const supplied = req.get('X-CSRF-Token')
  if (!constantTimeHashMatch(supplied, req.auth?.csrfTokenHash)) {
    return res.status(403).json({ error: 'Invalid CSRF token.' })
  }
  next()
}
