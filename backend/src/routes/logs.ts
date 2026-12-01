import { Router, Request, Response, NextFunction } from 'express'
import fs from 'fs'
import path from 'path'
import { loadCustomConfig, saveCustomConfig } from '../config/loader'
import { UpstreamSchema } from '../config/schema'
import { getRecentLogs, streamLogsSSE, clearLogs } from '../services/logService'
import { queryPersistedLogs, clearPersistedLogs } from '../services/logStore'
import { triggerBlockyReload } from '../services/blockyService'

const router = Router()
const LOG_DIR = process.env.LOG_DIR ?? path.join(process.env.CONFIG_DIR ?? path.join(process.cwd(), '..', 'config'), 'logs')

// GET /api/logs — recent logs (with optional filters)
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  const { domain, clientIP, status, recordType, action, limit, offset, startTime, endTime } =
    req.query as Record<string, string>
  try {
    const startTimestamp = startTime ? Date.parse(startTime) : undefined
    const endTimestamp = endTime ? Date.parse(endTime) : undefined
    if (
      (startTime && !Number.isFinite(startTimestamp)) ||
      (endTime && !Number.isFinite(endTimestamp)) ||
      (startTimestamp !== undefined && endTimestamp !== undefined && startTimestamp > endTimestamp)
    ) {
      res.status(400).json({ error: 'Invalid log time range' })
      return
    }

    const parsedAction: 'allow' | 'block' | undefined = action === 'allow' || action === 'block'
      ? action
      : undefined

    const parsedLimit = limit ? Number.parseInt(limit, 10) : 200
    const parsedOffset = offset ? Number.parseInt(offset, 10) : 0
    const filters = {
      startTime,
      endTime,
      domain,
      clientIP,
      status,
      recordType,
      action: parsedAction,
      limit: Number.isFinite(parsedLimit) ? parsedLimit : 200,
      offset: Number.isFinite(parsedOffset) ? Math.max(0, parsedOffset) : 0,
    }

    const persisted = await queryPersistedLogs(filters)
    if (persisted.length > 0) {
      res.json(persisted)
      return
    }

    // Fallback for startup/demo before persistence is initialized.
    const inMemory = getRecentLogs(filters)
    res.json(inMemory)
  } catch (err) {
    next(err)
  }
})

// DELETE /api/logs — clear in-memory logs and optionally clear files in LOG_DIR
router.delete('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const removedBuffer = clearLogs()
    const removedPersisted = await clearPersistedLogs()
    let removedFiles = 0

    if (req.query.files === 'true' && fs.existsSync(LOG_DIR)) {
      const entries = fs.readdirSync(LOG_DIR)
      for (const name of entries) {
        if (!name.endsWith('.log')) continue
        const fullPath = path.join(LOG_DIR, name)
        fs.truncateSync(fullPath, 0)
        removedFiles++
      }
    }

    res.json({ cleared: true, removedBuffer, removedPersisted, removedFiles })
  } catch (err) {
    next(err)
  }
})

// GET /api/logs/upstreams — current upstream list from custom config
router.get('/upstreams', (_req: Request, res: Response) => {
  const config = loadCustomConfig()
  res.json({ upstreams: config.upstreams ?? [] })
})

// PUT /api/logs/upstreams — save upstream list (max 5)
router.put('/upstreams', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const upstreams = UpstreamSchema.parse(req.body?.upstreams)
    const config = loadCustomConfig()
    config.upstreams = upstreams
    saveCustomConfig(config)
    const reload = await triggerBlockyReload()
    res.json({ upstreams, reload })
  } catch (err) {
    next(err)
  }
})

// GET /events/logs — SSE stream
router.get('/stream', (req: Request, res: Response) => {
  const { domain, clientIP, status, recordType, action } = req.query as Record<string, string>

  streamLogsSSE(res, {
    domain,
    clientIP,
    status,
    recordType,
    action: action === 'allow' || action === 'block' ? action : undefined,
  })
})

export default router
