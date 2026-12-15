import express from 'express'
import cors from 'cors'
import { errorHandler } from './middleware/errorHandler'
import { requireAuth, isAuthEnabled } from './middleware/auth'
import adsProfilesRouter from './routes/adsProfiles'
import groupsRouter from './routes/groups'
import dnsRouter from './routes/dns'
import logsRouter from './routes/logs'
import dashboardRouter from './routes/dashboard'
import listFilesRouter from './routes/listFiles'
import configRouter from './routes/config'
import clientsRouter from './routes/clients'
import listUpdatesRouter from './routes/listUpdates'
import versionRouter from './routes/version'
import authRouter from './routes/auth'
import { startDemoLogs } from './services/logService'
import { startLogIngest } from './services/logIngest'
import { initLogStore } from './services/logStore'
import { loadCustomConfig } from './config/loader'
import { startListUpdateScheduler } from './services/listUpdateScheduler'

const app = express()
const PORT = process.env.PORT ?? 4000

app.use(cors({ origin: process.env.CORS_ORIGIN ?? 'http://localhost:3000' }))
app.use(express.json())

// ─── Health check ─────────────────────────────────────────────────────────────
app.get('/health', (_req, res) => {
  res.json({ ok: true, timestamp: new Date().toISOString() })
})

// Auth endpoints (session, login, logout) must stay reachable without a session.
app.use('/api/auth', authRouter)

app.use('/api', requireAuth)
app.use('/events', requireAuth)

// ─── Config export (read-only snapshot of custom.yaml) ───────────────────────
// ─── Routers ──────────────────────────────────────────────────────────────────
app.use('/api/config', configRouter)
app.use('/api/clients', clientsRouter)
app.use('/api/ads-profiles', adsProfilesRouter)
app.use('/api/groups', groupsRouter)
app.use('/api/dns', dnsRouter)
app.use('/api/logs', logsRouter)
app.use('/api/dashboard', dashboardRouter)
app.use('/api/list-files', listFilesRouter)
app.use('/api/list-updates', listUpdatesRouter)
app.use('/api/version', versionRouter)

// SSE logs stream is also accessible at /events/logs for convenience
app.get('/events/logs', (req, res) => {
  const { domain, clientIP, status, recordType, action } = req.query as Record<string, string>
  const { streamLogsSSE } = require('./services/logService')
  streamLogsSSE(res, {
    domain,
    clientIP,
    status,
    recordType,
    action: action === 'allow' || action === 'block' ? action : undefined,
  }, loadCustomConfig().clientNames)
})

// ─── Error handler (must be last) ────────────────────────────────────────────
app.use(errorHandler)

// ─── Start ────────────────────────────────────────────────────────────────────
async function bootstrap(): Promise<void> {
  await initLogStore()
  startListUpdateScheduler()

  app.listen(PORT, () => {
    console.log(`Blocky WebUI backend running on http://localhost:${PORT}`)
    console.log(`  Config dir: ${process.env.CONFIG_DIR ?? '../config'}`)
    if (isAuthEnabled()) {
      console.log('  Auth: enabled (username/password sign-in)')
    } else {
      console.log('  Auth: disabled')
    }
    if (!process.env.BLOCKY_URL) {
      console.log('  [demo mode] BLOCKY_URL not set — using demo data')
      startDemoLogs()
    } else {
      // Real mode: tail Blocky's CSV query log (queryLog.type=csv in config.yaml)
      startLogIngest()
    }
  })
}

bootstrap().catch((err) => {
  console.error('[startup] Failed to initialize backend:', err instanceof Error ? err.message : String(err))
  process.exit(1)
})

export default app
