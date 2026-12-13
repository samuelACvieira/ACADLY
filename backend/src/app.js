import express from 'express'
import { pool } from './config/database.js'
import authRoutes from './routes/auth.js'
import resourceRoutes from './routes/resources.js'
import academicRoutes from './routes/academic.js'
import { requireAuth } from './middleware/auth.js'

const app = express()
const configuredOrigins = (process.env.FRONTEND_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)

app.disable('x-powered-by')
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")

  const origin = req.get('Origin')
  if (origin && !configuredOrigins.includes(origin)) {
    return res.status(403).json({ error: 'Origem não permitida.' })
  }
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
    res.setHeader('Access-Control-Allow-Credentials', 'true')
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,X-CSRF-Token')
  }
  if (req.method === 'OPTIONS') return res.status(204).end()
  next()
})

app.use(express.json({ limit: '32kb' }))

app.get('/api/v1/health', async (req, res) => {
  await pool.query('SELECT 1')
  return res.json({ status: 'ok' })
})

app.use('/api/v1/auth', authRoutes)

const privateApi = express.Router()
privateApi.use(requireAuth)
privateApi.use(academicRoutes)
privateApi.use(resourceRoutes)
app.use('/api/v1', privateApi)

app.use((req, res) => res.status(404).json({ error: 'Rota não encontrada.' }))
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error)
  if (error.code === '23505') return res.status(409).json({ error: 'Registro já existente.' })
  if (error.code === '23503') return res.status(400).json({ error: 'Referência inválida.' })
  if (error.code === '23514' || error.code === '22P02') {
    return res.status(400).json({ error: 'Dados inválidos.' })
  }
  if (error.status === 400 && error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'JSON inválido.' })
  }
  console.error('API request failed:', error.code || error.name || 'unknown')
  return res.status(500).json({ error: 'Erro interno do servidor.' })
})

export default app
