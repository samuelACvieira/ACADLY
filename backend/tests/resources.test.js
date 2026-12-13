import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import app from '../src/app.js'
import { pool } from '../src/config/database.js'

const suffix = randomUUID()
const password = 'Acadly-CRUD-Test-Password!'
const emails = [`acadly-crud-${suffix}-a@example.test`, `acadly-crud-${suffix}-b@example.test`]
const users = []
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

async function register(email, name) {
  const response = await call('/auth/register', {
    method: 'POST', body: { name, email, password },
  })
  assert.equal(response.status, 201)
  const cookie = response.headers.get('set-cookie').split(';', 1)[0]
  const body = await response.json()
  users.push(body.user.id)
  return { cookie, csrf: body.csrfToken }
}

async function expectHidden(path, id, session) {
  const getResponse = await call(`${path}/${id}`, { cookie: session.cookie })
  const getBody = await getResponse.json()
  assert.equal(getResponse.status, 404, getBody.error)
  assert.equal((await call(`${path}/${id}`, {
    method: 'PATCH', cookie: session.cookie, csrf: session.csrf, body: path === '/disciplines' ? { name: 'forbidden' } : path === '/study-sessions' ? { actual_start_at: new Date().toISOString() } : { title: 'forbidden' },
  })).status, 404)
  assert.equal((await call(`${path}/${id}`, {
    method: 'DELETE', cookie: session.cookie, csrf: session.csrf,
  })).status, 404)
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
  if (users.length) {
    for (const table of [
      'notification_settings', 'notifications', 'study_sessions',
      'activities', 'study_plans', 'disciplines', 'auth_sessions',
    ]) {
      await pool.query(`DELETE FROM ${table} WHERE user_id = ANY($1::uuid[])`, [users])
    }
    await pool.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [users])
  }
  await pool.end()
})

test('CRUD routes scope every record to the authenticated user', async () => {
  const alice = await register(emails[0], 'CRUD Alice')
  const bob = await register(emails[1], 'CRUD Bob')

  const disciplineResponse = await call('/disciplines', {
    method: 'POST', cookie: alice.cookie, csrf: alice.csrf, body: { name: 'Physics' },
  })
  assert.equal(disciplineResponse.status, 201)
  const discipline = (await disciplineResponse.json()).data
  await expectHidden('/disciplines', discipline.id, bob)
  assert.deepEqual((await call('/disciplines', { cookie: bob.cookie }).then((r) => r.json())).data, [])

  const disciplineUpdate = await call(`/disciplines/${discipline.id}`, {
    method: 'PATCH', cookie: alice.cookie, csrf: alice.csrf, body: { name: 'Physics II' },
  })
  assert.equal((await disciplineUpdate.json()).data.name, 'Physics II')

  const crossDiscipline = await call('/activities', {
    method: 'POST', cookie: bob.cookie, csrf: bob.csrf,
    body: { title: 'Invalid link', discipline_id: discipline.id },
  })
  assert.equal(crossDiscipline.status, 400)

  const activityResponse = await call('/activities', {
    method: 'POST', cookie: alice.cookie, csrf: alice.csrf,
    body: { title: 'Lab', discipline_id: discipline.id },
  })
  assert.equal(activityResponse.status, 201)
  const activity = (await activityResponse.json()).data
  await expectHidden('/activities', activity.id, bob)
  assert.equal((await call(`/activities/${activity.id}`, {
    method: 'PATCH', cookie: alice.cookie, csrf: alice.csrf,
    body: { description: 'Updated' },
  })).status, 200)
  assert.equal((await call(`/activities/${activity.id}`, {
    method: 'DELETE', cookie: alice.cookie, csrf: alice.csrf,
  })).status, 204)

  const planResponse = await call('/study-plans', {
    method: 'POST', cookie: alice.cookie, csrf: alice.csrf,
    body: { title: 'Week 1', week_start: new Date().toISOString() },
  })
  assert.equal(planResponse.status, 201)
  const plan = (await planResponse.json()).data
  await expectHidden('/study-plans', plan.id, bob)

  const crossPlanSession = await call('/study-sessions', {
    method: 'POST', cookie: bob.cookie, csrf: bob.csrf,
    body: { study_plan_id: plan.id, planned_start_at: new Date().toISOString(), planned_end_at: new Date(Date.now() + 3600000).toISOString() },
  })
  assert.equal(crossPlanSession.status, 400)

  const start = new Date(Date.now() + 3600000)
  const end = new Date(Date.now() + 7200000)
  const studyResponse = await call('/study-sessions', {
    method: 'POST', cookie: alice.cookie, csrf: alice.csrf,
    body: {
      study_plan_id: plan.id, discipline_id: discipline.id,
      planned_start_at: start.toISOString(), planned_end_at: end.toISOString(),
    },
  })
  assert.equal(studyResponse.status, 201)
  const study = (await studyResponse.json()).data
  await expectHidden('/study-sessions', study.id, bob)
  assert.equal((await call(`/study-sessions/${study.id}`, {
    method: 'PATCH', cookie: alice.cookie, csrf: alice.csrf,
    body: { actual_start_at: start.toISOString(), actual_end_at: end.toISOString() },
  })).status, 200)
  assert.equal((await call(`/study-sessions/${study.id}`, {
    method: 'DELETE', cookie: alice.cookie, csrf: alice.csrf,
  })).status, 204)

  const notificationResponse = await call('/notifications', {
    method: 'POST', cookie: alice.cookie, csrf: alice.csrf,
    body: { title: 'Reminder', message: 'Review notes' },
  })
  assert.equal(notificationResponse.status, 201)
  const notification = (await notificationResponse.json()).data
  await expectHidden('/notifications', notification.id, bob)
  assert.equal((await call(`/notifications/${notification.id}`, {
    method: 'PATCH', cookie: alice.cookie, csrf: alice.csrf,
    body: { read_at: new Date().toISOString() },
  })).status, 200)
  assert.equal((await call(`/notifications/${notification.id}`, {
    method: 'DELETE', cookie: alice.cookie, csrf: alice.csrf,
  })).status, 204)

  const settingDefault = await call('/notification-settings', { cookie: alice.cookie })
  assert.deepEqual((await settingDefault.json()).data.preferences, {})
  const settingSave = await call('/notification-settings', {
    method: 'PUT', cookie: alice.cookie, csrf: alice.csrf,
    body: { preferences: { in_app: true } },
  })
  assert.equal((await settingSave.json()).data.preferences.in_app, true)
  assert.equal((await call('/notification-settings', {
    method: 'DELETE', cookie: alice.cookie, csrf: alice.csrf,
  })).status, 204)

  assert.equal((await call(`/study-plans/${plan.id}`, {
    method: 'PATCH', cookie: alice.cookie, csrf: alice.csrf, body: { title: 'Week 1 revised' },
  })).status, 200)
  assert.equal((await call(`/study-plans/${plan.id}`, {
    method: 'DELETE', cookie: alice.cookie, csrf: alice.csrf,
  })).status, 204)
  assert.equal((await call(`/disciplines/${discipline.id}`, {
    method: 'DELETE', cookie: alice.cookie, csrf: alice.csrf,
  })).status, 204)
})
