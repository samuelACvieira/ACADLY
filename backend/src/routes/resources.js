import { Router } from 'express'
import { pool } from '../config/database.js'
import { requireCsrf } from '../middleware/auth.js'

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const resources = {
  disciplines: {
    table: 'disciplines',
    fields: { name: { type: 'text', required: true, max: 160 } },
    columns: ['id', 'user_id', 'name', 'created_at', 'updated_at'],
    updatedAt: true,
  },
  activities: {
    table: 'activities',
    fields: {
      title: { type: 'text', required: true, max: 240 },
      activity_type: { type: 'enum', values: ['task', 'exam', 'assignment'] },
      priority: { type: 'enum', values: ['low', 'medium', 'high'] },
      description: { type: 'text', nullable: true, max: 5000 },
      discipline_id: { type: 'uuid', nullable: true },
      due_at: { type: 'timestamp', nullable: true },
      completed_at: { type: 'timestamp', nullable: true },
    },
    columns: ['id', 'user_id', 'discipline_id', 'title', 'activity_type', 'priority', 'description', 'due_at', 'completed_at', 'created_at', 'updated_at'],
    updatedAt: true,
  },
  'study-plans': {
    table: 'study_plans',
    fields: {
      title: { type: 'text', required: true, max: 240 },
      week_start: { type: 'timestamp', required: true },
    },
    columns: ['id', 'user_id', 'title', 'week_start', 'created_at', 'updated_at'],
    updatedAt: true,
  },
  'study-sessions': {
    table: 'study_sessions',
    fields: {
      study_plan_id: { type: 'uuid', nullable: true },
      discipline_id: { type: 'uuid', nullable: true },
      planned_start_at: { type: 'timestamp', nullable: true },
      planned_end_at: { type: 'timestamp', nullable: true },
      actual_start_at: { type: 'timestamp', nullable: true },
      actual_end_at: { type: 'timestamp', nullable: true },
    },
    columns: ['id', 'user_id', 'study_plan_id', 'discipline_id', 'planned_start_at', 'planned_end_at', 'actual_start_at', 'actual_end_at', 'created_at', 'updated_at'],
    updatedAt: true,
  },
  notifications: {
    table: 'notifications',
    fields: {
      title: { type: 'text', required: true, max: 240 },
      message: { type: 'text', required: true, max: 5000 },
      read_at: { type: 'timestamp', nullable: true },
    },
    columns: ['id', 'user_id', 'title', 'message', 'created_at', 'read_at'],
    updatedAt: false,
  },
}

function validateField(value, spec) {
  if (value === null && spec.nullable) return { valid: true, value: null }
  if (spec.type === 'text') {
    if (typeof value !== 'string') return { valid: false }
    const normalized = value.trim()
    if ((!normalized && spec.required) || normalized.length > spec.max) return { valid: false }
    return { valid: true, value: normalized }
  }
  if (spec.type === 'uuid') {
    return typeof value === 'string' && uuidPattern.test(value)
      ? { valid: true, value }
      : { valid: false }
  }
  if (spec.type === 'enum') {
    return typeof value === 'string' && spec.values.includes(value)
      ? { valid: true, value }
      : { valid: false }
  }
  if (spec.type === 'timestamp') {
    if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) return { valid: false }
    return { valid: true, value: new Date(value).toISOString() }
  }
  return { valid: false }
}

function validateInput(config, body, partial) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Corpo inválido.' }
  }
  const keys = Object.keys(body)
  if (!keys.length) return { error: 'Informe ao menos um campo.' }
  if (keys.some((key) => !(key in config.fields))) {
    return { error: 'Um ou mais campos não são permitidos.' }
  }

  const values = {}
  for (const [key, spec] of Object.entries(config.fields)) {
    if (Object.hasOwn(body, key)) {
      const result = validateField(body[key], spec)
      if (!result.valid) return { error: `Campo inválido: ${key}.` }
      values[key] = result.value
    } else if (!partial && spec.required) {
      return { error: `Campo obrigatório: ${key}.` }
    }
  }

  if (!partial && config.table === 'study_sessions'
      && !values.planned_start_at && !values.actual_start_at) {
    return { error: 'Informe um horário planejado ou realizado.' }
  }
  return { values }
}

function createCrudRouter(config) {
  const router = Router()

  router.get('/', async (req, res) => {
    const result = await pool.query(
      `SELECT ${config.columns.join(', ')}
         FROM ${config.table}
        WHERE user_id = $1
        ORDER BY created_at DESC
        LIMIT 100`,
      [req.auth.userId],
    )
    return res.json({ data: result.rows })
  })

  router.post('/', requireCsrf, async (req, res) => {
    const parsed = validateInput(config, req.body, false)
    if (parsed.error) return res.status(400).json({ error: parsed.error })
    const entries = Object.entries(parsed.values)
    const columns = ['user_id', ...entries.map(([key]) => key)]
    const values = [req.auth.userId, ...entries.map(([, value]) => value)]
    const placeholders = values.map((_, index) => `$${index + 1}`)
    const result = await pool.query(
      `INSERT INTO ${config.table} (${columns.join(', ')})
       VALUES (${placeholders.join(', ')})
       RETURNING ${config.columns.join(', ')}`,
      values,
    )
    return res.status(201).json({ data: result.rows[0] })
  })

  router.get('/:id', async (req, res) => {
    if (!uuidPattern.test(req.params.id)) return res.status(400).json({ error: 'ID inválido.' })
    const result = await pool.query(
      `SELECT ${config.columns.join(', ')}
         FROM ${config.table}
        WHERE id = $1 AND user_id = $2`,
      [req.params.id, req.auth.userId],
    )
    if (result.rowCount === 0) return res.status(404).json({ error: 'Registro não encontrado.' })
    return res.json({ data: result.rows[0] })
  })

  router.patch('/:id', requireCsrf, async (req, res) => {
    if (!uuidPattern.test(req.params.id)) return res.status(400).json({ error: 'ID inválido.' })
    const parsed = validateInput(config, req.body, true)
    if (parsed.error) return res.status(400).json({ error: parsed.error })
    const entries = Object.entries(parsed.values)
    const assignments = entries.map(([key], index) => `${key} = $${index + 1}`)
    const values = entries.map(([, value]) => value)
    if (config.updatedAt) assignments.push('updated_at = now()')
    values.push(req.params.id, req.auth.userId)

    const result = await pool.query(
      `UPDATE ${config.table}
          SET ${assignments.join(', ')}
        WHERE id = $${values.length - 1} AND user_id = $${values.length}
        RETURNING ${config.columns.join(', ')}`,
      values,
    )
    if (result.rowCount === 0) return res.status(404).json({ error: 'Registro não encontrado.' })
    return res.json({ data: result.rows[0] })
  })

  router.delete('/:id', requireCsrf, async (req, res) => {
    if (!uuidPattern.test(req.params.id)) return res.status(400).json({ error: 'ID inválido.' })
    const result = await pool.query(
      `DELETE FROM ${config.table} WHERE id = $1 AND user_id = $2 RETURNING id`,
      [req.params.id, req.auth.userId],
    )
    if (result.rowCount === 0) return res.status(404).json({ error: 'Registro não encontrado.' })
    return res.status(204).end()
  })

  return router
}

const router = Router()
router.use((req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return requireCsrf(req, res, next)
  next()
})

for (const [path, config] of Object.entries(resources)) {
  router.use(`/${path}`, createCrudRouter(config))
}

router.get('/notification-settings', async (req, res) => {
  const result = await pool.query(
    'SELECT user_id, preferences, created_at, updated_at FROM notification_settings WHERE user_id = $1',
    [req.auth.userId],
  )
  return res.json({ data: result.rows[0] ?? { user_id: req.auth.userId, preferences: {} } })
})

router.put('/notification-settings', async (req, res) => {
  const preferences = req.body?.preferences
  if (preferences === null || typeof preferences !== 'object' || Array.isArray(preferences)) {
    return res.status(400).json({ error: 'preferences deve ser um objeto JSON.' })
  }
  const result = await pool.query(
    `INSERT INTO notification_settings (user_id, preferences)
     VALUES ($1, $2::jsonb)
     ON CONFLICT (user_id)
     DO UPDATE SET preferences = EXCLUDED.preferences, updated_at = now()
     RETURNING user_id, preferences, created_at, updated_at`,
    [req.auth.userId, JSON.stringify(preferences)],
  )
  return res.json({ data: result.rows[0] })
})

router.delete('/notification-settings', async (req, res) => {
  await pool.query('DELETE FROM notification_settings WHERE user_id = $1', [req.auth.userId])
  return res.status(204).end()
})

export default router
