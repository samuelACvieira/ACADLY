import { Router } from 'express'
import { pool } from '../config/database.js'
import { requireCsrf } from '../middleware/auth.js'

const router = Router()
const periods = new Set(['daily', 'weekly', 'monthly'])
const defaultTimeZone = 'America/Sao_Paulo'
const isoDate = /^\d{4}-\d{2}-\d{2}$/
const validDay = (value) => {
  if (!isoDate.test(value)) return false
  const parsed = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0,10) === value
}
function requestedTimeZone(req) {
  const timeZone = req.query.timezone ?? defaultTimeZone
  if (typeof timeZone !== 'string' || timeZone.length > 80) return null
  try { new Intl.DateTimeFormat('en-US', { timeZone }); return timeZone }
  catch { return null }
}

router.get('/dashboard', async (req, res) => {
  const timeZone = requestedTimeZone(req)
  if (!timeZone) return res.status(400).json({ error: 'Fuso horário inválido.' })
  const userId = req.auth.userId
  const [counts, weekly, goals, active, upcoming] = await Promise.all([
    pool.query(`SELECT
      (SELECT count(*)::int FROM disciplines WHERE user_id=$1) AS disciplines,
      (SELECT count(*)::int FROM study_plans WHERE user_id=$1) AS study_plans,
      (SELECT count(*)::int FROM study_sessions WHERE user_id=$1) AS study_sessions,
      (SELECT count(*)::int FROM notifications WHERE user_id=$1) AS notifications,
      (SELECT count(*)::int FROM activities WHERE user_id=$1 AND completed_at IS NULL) AS pending_activities,
      (SELECT count(*)::int FROM activities WHERE user_id=$1 AND completed_at IS NULL AND due_at < now()) AS overdue_activities,
      (SELECT count(*)::int FROM activities WHERE user_id=$1 AND completed_at IS NOT NULL) AS completed_activities,
      (SELECT count(*)::int FROM notifications WHERE user_id=$1 AND read_at IS NULL) AS unread_notifications`, [userId]),
    pool.query(`SELECT COALESCE(sum(GREATEST(0, extract(epoch FROM (actual_end_at-actual_start_at))/60)),0)::int AS minutes
      FROM study_sessions WHERE user_id=$1
        AND actual_start_at >= (date_trunc('week', now() AT TIME ZONE $2) AT TIME ZONE $2)
        AND actual_start_at <= now() AND actual_end_at IS NOT NULL`, [userId,timeZone]),
    pool.query('SELECT period,target_minutes FROM study_goals WHERE user_id=$1 ORDER BY period', [userId]),
    pool.query(`SELECT id,discipline_id,actual_start_at FROM study_sessions
      WHERE user_id=$1 AND actual_start_at IS NOT NULL AND actual_end_at IS NULL LIMIT 1`, [userId]),
    pool.query(`SELECT id,title,activity_type,priority,due_at FROM activities
      WHERE user_id=$1 AND completed_at IS NULL AND due_at >= now()
      ORDER BY due_at ASC LIMIT 5`, [userId]),
  ])
  return res.json({ data: { ...counts.rows[0], studied_minutes_week: weekly.rows[0].minutes, goals: goals.rows, active_session: active.rows[0] ?? null, upcoming: upcoming.rows } })
})

router.get('/calendar', async (req, res) => {
  const timeZone = requestedTimeZone(req)
  if (!timeZone) return res.status(400).json({ error: 'Fuso horário inválido.' })
  const from = req.query.from
  const to = req.query.to
  if (typeof from !== 'string' || typeof to !== 'string' || !validDay(from) || !validDay(to) || from >= to || (new Date(`${to}T00:00:00Z`)-new Date(`${from}T00:00:00Z`)) > 62*86400000) {
    return res.status(400).json({ error: 'Informe um intervalo de datas válido.' })
  }
  const [activities, sessions] = await Promise.all([
    pool.query(`SELECT id,title AS label,activity_type AS kind,priority,due_at AS starts_at,
        to_char(due_at AT TIME ZONE $4,'YYYY-MM-DD') AS calendar_date,
        NULL::timestamptz AS ends_at,completed_at IS NOT NULL AS completed
      FROM activities WHERE user_id=$1
        AND due_at >= ($2::date::timestamp AT TIME ZONE $4)
        AND due_at < ($3::date::timestamp AT TIME ZONE $4) ORDER BY due_at`, [req.auth.userId, from, to,timeZone]),
    pool.query(`SELECT id,'Sessão de estudo' AS label,'study' AS kind,'medium' AS priority,
        COALESCE(planned_start_at,actual_start_at) AS starts_at,
        to_char(COALESCE(planned_start_at,actual_start_at) AT TIME ZONE $4,'YYYY-MM-DD') AS calendar_date,
        COALESCE(planned_end_at,actual_end_at) AS ends_at,actual_end_at IS NOT NULL AS completed
      FROM study_sessions WHERE user_id=$1
        AND COALESCE(planned_start_at,actual_start_at) >= ($2::date::timestamp AT TIME ZONE $4)
        AND COALESCE(planned_start_at,actual_start_at) < ($3::date::timestamp AT TIME ZONE $4)
      ORDER BY starts_at`, [req.auth.userId, from, to,timeZone]),
  ])
  const data = [...activities.rows, ...sessions.rows].sort((a,b) => new Date(a.starts_at)-new Date(b.starts_at))
  return res.json({ data })
})

router.get('/reports', async (req, res) => {
  const timeZone = requestedTimeZone(req)
  if (!timeZone) return res.status(400).json({ error: 'Fuso horário inválido.' })
  if (req.query.period && !['week','month'].includes(req.query.period)) return res.status(400).json({ error: 'Período de relatório inválido.' })
  const period = req.query.period === 'month' ? 'month' : 'week'
  const days = period === 'month' ? 30 : 7
  const [daily, byDiscipline, totals] = await Promise.all([
    pool.query(`WITH today AS (SELECT (now() AT TIME ZONE $3)::date AS day),
      days AS (SELECT generate_series(today.day-($2::int-1),today.day,'1 day')::date AS day FROM today)
      SELECT days.day,COALESCE(sum(GREATEST(0,extract(epoch FROM (s.actual_end_at-s.actual_start_at))/60)),0)::int AS minutes
      FROM days LEFT JOIN study_sessions s ON s.user_id=$1 AND s.actual_end_at IS NOT NULL
        AND (s.actual_start_at AT TIME ZONE $3)::date=days.day
      GROUP BY days.day ORDER BY days.day`, [req.auth.userId, days,timeZone]),
    pool.query(`SELECT d.id,d.name,COALESCE(sum(GREATEST(0,extract(epoch FROM (s.actual_end_at-s.actual_start_at))/60)),0)::int AS minutes
      FROM disciplines d LEFT JOIN study_sessions s ON s.user_id=d.user_id AND s.discipline_id=d.id AND s.actual_end_at IS NOT NULL
        AND (s.actual_start_at AT TIME ZONE $3) >= (((now() AT TIME ZONE $3)::date-($2::int-1))::timestamp)
        AND s.actual_start_at <= now()
      WHERE d.user_id=$1 GROUP BY d.id,d.name ORDER BY minutes DESC,d.name`, [req.auth.userId, days,timeZone]),
    pool.query(`SELECT count(*) FILTER (WHERE completed_at IS NULL)::int AS pending,
        count(*) FILTER (WHERE completed_at IS NOT NULL)::int AS completed,
        count(*) FILTER (WHERE completed_at IS NULL AND due_at < now())::int AS overdue
      FROM activities WHERE user_id=$1`, [req.auth.userId]),
  ])
  return res.json({ data: { period, daily: daily.rows, by_discipline: byDiscipline.rows, activities: totals.rows[0] } })
})

router.get('/insights', async (req, res) => {
  const timeZone = requestedTimeZone(req)
  if (!timeZone) return res.status(400).json({ error: 'Fuso horário inválido.' })
  const userId = req.auth.userId
  const [overdue, priorities, distribution, goals] = await Promise.all([
    pool.query(`SELECT id,title,activity_type,due_at,priority FROM activities WHERE user_id=$1 AND completed_at IS NULL AND due_at < now() ORDER BY due_at LIMIT 5`, [userId]),
    pool.query(`SELECT id,title,activity_type,due_at,priority FROM activities WHERE user_id=$1 AND completed_at IS NULL AND due_at >= now() AND (priority='high' OR due_at < now()+interval '3 days') ORDER BY (priority='high') DESC,due_at LIMIT 5`, [userId]),
    pool.query(`SELECT d.id,d.name,COALESCE(sum(GREATEST(0,extract(epoch FROM (s.actual_end_at-s.actual_start_at))/60)),0)::int AS studied_minutes
      FROM disciplines d LEFT JOIN study_sessions s ON s.user_id=d.user_id AND s.discipline_id=d.id AND s.actual_end_at IS NOT NULL AND s.actual_start_at >= now()-interval '7 days'
      WHERE d.user_id=$1 GROUP BY d.id,d.name ORDER BY studied_minutes,d.name`, [userId]),
    pool.query(`SELECT g.period,g.target_minutes,COALESCE(sum(GREATEST(0,extract(epoch FROM (s.actual_end_at-s.actual_start_at))/60)),0)::int AS studied_minutes
      FROM study_goals g LEFT JOIN study_sessions s ON s.user_id=g.user_id AND s.actual_end_at IS NOT NULL AND
        s.actual_start_at >= CASE g.period
          WHEN 'daily' THEN (date_trunc('day',now() AT TIME ZONE $2) AT TIME ZONE $2)
          WHEN 'weekly' THEN (date_trunc('week',now() AT TIME ZONE $2) AT TIME ZONE $2)
          ELSE (date_trunc('month',now() AT TIME ZONE $2) AT TIME ZONE $2) END
        AND s.actual_start_at <= now()
      WHERE g.user_id=$1 GROUP BY g.period,g.target_minutes ORDER BY g.period`, [userId,timeZone]),
  ])
  const suggestions = []
  if (overdue.rowCount) suggestions.push({ key: 'overdue', title: `${overdue.rowCount} atividade(s) atrasada(s)`, detail: 'Revise os prazos e escolha uma próxima ação pequena.', action: '/activities' })
  if (priorities.rowCount) suggestions.push({ key: 'priority', title: 'Priorize o que vence primeiro', detail: 'Há atividades prioritárias ou com prazo nos próximos três dias.', action: '/activities' })
  const lightest = distribution.rows.find((row) => row.studied_minutes === 0)
  if (lightest) suggestions.push({ key: 'balance', title: `Abra espaço para ${lightest.name}`, detail: 'Esta disciplina ainda não tem tempo registrado nos últimos sete dias.', action: '/study-sessions' })
  for (const goal of goals.rows) {
    if (goal.studied_minutes < goal.target_minutes) suggestions.push({ key: `goal-${goal.period}`, title: `Meta ${goal.period === 'daily' ? 'diária' : goal.period === 'weekly' ? 'semanal' : 'mensal'} em andamento`, detail: `Faltam ${Math.max(0, goal.target_minutes-goal.studied_minutes)} minutos para a meta.`, action: '/study-sessions' })
  }
  if (!suggestions.length) suggestions.push({ key: 'steady', title: 'Você está em dia', detail: 'Continue registrando sessões para acompanhar seu progresso.', action: '/study-sessions' })
  return res.json({ data: { overdue: overdue.rows, priorities: priorities.rows, distribution: distribution.rows, goals: goals.rows, suggestions } })
})

router.get('/goals', async (req, res) => {
  const result = await pool.query('SELECT id,period,target_minutes,created_at,updated_at FROM study_goals WHERE user_id=$1 ORDER BY period', [req.auth.userId])
  return res.json({ data: result.rows })
})

router.put('/goals/:period', requireCsrf, async (req, res) => {
  const { period } = req.params
  const minutes = req.body?.target_minutes
  const maxMinutes = period === 'daily' ? 1440 : period === 'weekly' ? 10080 : 44640
  if (!periods.has(period) || !Number.isInteger(minutes) || minutes < 15 || minutes > maxMinutes) {
    return res.status(400).json({ error: 'Período ou duração de meta inválidos.' })
  }
  const result = await pool.query(`INSERT INTO study_goals(user_id,period,target_minutes) VALUES($1,$2,$3)
    ON CONFLICT(user_id,period) DO UPDATE SET target_minutes=EXCLUDED.target_minutes,updated_at=now()
    RETURNING id,period,target_minutes,created_at,updated_at`, [req.auth.userId,period,minutes])
  return res.json({ data: result.rows[0] })
})

router.delete('/goals/:period', requireCsrf, async (req, res) => {
  if (!periods.has(req.params.period)) return res.status(400).json({ error: 'Período inválido.' })
  await pool.query('DELETE FROM study_goals WHERE user_id=$1 AND period=$2', [req.auth.userId,req.params.period])
  return res.status(204).end()
})

export default router
