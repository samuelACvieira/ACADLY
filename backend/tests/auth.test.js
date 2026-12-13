import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import app from '../src/app.js'
import { pool } from '../src/config/database.js'

const email = `acadly-auth-test-${randomUUID()}@example.test`
const password = 'Acadly-Test-Password-2026!'
const updatedPassword = 'Acadly-Test-Password-Updated-2026!'
let userId
let server
let baseUrl

async function call(path, options = {}) {
  const headers = new Headers()
  if (options.cookie) headers.set('Cookie', options.cookie)
  if (options.csrf) headers.set('X-CSRF-Token', options.csrf)
  let body
  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(options.body)
  }
  return fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET', headers, body,
  })
}

function cookieFrom(response) {
  const value = response.headers.get('set-cookie')
  assert.ok(value?.includes('HttpOnly'))
  assert.ok(value.includes('SameSite=Lax'))
  return value.split(';', 1)[0]
}

before(async () => {
  server = app.listen(0, '127.0.0.1')
  await new Promise((resolve, reject) => {
    server.once('listening', resolve)
    server.once('error', reject)
  })
  baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`
})

after(async () => {
  if (server) {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
  if (userId) {
    await pool.query('DELETE FROM auth_sessions WHERE user_id = $1', [userId])
    await pool.query('DELETE FROM users WHERE id = $1', [userId])
  }
  await pool.end()
})

test('registration, Argon2id, sessions, CSRF, logout, and login throttling', async () => {
  const registration = await call('/auth/register', {
    method: 'POST', body: { name: 'Auth Test', email, password },
  })
  assert.equal(registration.status, 201)
  const cookie = cookieFrom(registration)
  const registered = await registration.json()
  userId = registered.user.id

  const hash = await pool.query('SELECT password_hash FROM users WHERE id = $1', [userId])
  assert.equal(hash.rows[0].password_hash.startsWith('$argon2id$'), true)
  const cookieValue = decodeURIComponent(cookie.slice(cookie.indexOf('=') + 1))
  const savedSession = await pool.query(
    'SELECT token_hash FROM auth_sessions WHERE user_id = $1',
    [userId],
  )
  assert.equal(savedSession.rows.some((row) => row.token_hash === cookieValue), false)

  assert.equal((await call('/auth/me')).status, 401)
  const firstMe = await call('/auth/me', { cookie })
  assert.equal(firstMe.status, 200)
  const firstMeBody = await firstMe.json()
  assert.equal((await call('/auth/me', { cookie, method: 'PATCH', body: { name: 'Blocked' } })).status, 403)

  const update = await call('/auth/me', {
    cookie, csrf: firstMeBody.csrfToken, method: 'PATCH', body: { name: 'Auth Test Updated' },
  })
  assert.equal(update.status, 200)
  assert.equal((await update.json()).user.name, 'Auth Test Updated')
  const persistedProfile = await call('/auth/me', { cookie })
  assert.equal((await persistedProfile.json()).user.name, 'Auth Test Updated')
  const currentCsrf = (await call('/auth/me', { cookie }).then((response) => response.json())).csrfToken

  assert.equal((await call('/auth/password', {
    cookie, csrf: currentCsrf, method: 'PATCH',
    body: { current_password: 'incorrect-current-password', new_password: updatedPassword },
  })).status, 401)
  assert.equal((await call('/auth/password', {
    cookie, csrf: currentCsrf, method: 'PATCH',
    body: { current_password: password, new_password: updatedPassword },
  })).status, 200)

  const oldPasswordLogin = await call('/auth/login', { method: 'POST', body: { email, password } })
  assert.equal(oldPasswordLogin.status, 401)
  const login = await call('/auth/login', { method: 'POST', body: { email, password: updatedPassword } })
  assert.equal(login.status, 200)
  const loginCookie = cookieFrom(login)
  const session = await login.json()
  assert.equal(session.user.name, 'Auth Test Updated')
  const refreshed = await call('/auth/me', { cookie: loginCookie })
  const refreshedBody = await refreshed.json()
  assert.equal(refreshedBody.user.id, userId)

  const logout = await call('/auth/logout', {
    cookie: loginCookie, csrf: refreshedBody.csrfToken, method: 'POST',
  })
  assert.equal(logout.status, 204)
  assert.equal((await call('/auth/me', { cookie: loginCookie })).status, 401)
  assert.equal(typeof session.csrfToken, 'string')

  let result = 0
  for (let attempt = 0; attempt < 12 && result !== 429; attempt += 1) {
    result = (await call('/auth/login', {
      method: 'POST', body: { email, password: 'wrong-password-value' },
    })).status
    if (result !== 429) assert.equal(result, 401)
  }
  assert.equal(result, 429)
})
