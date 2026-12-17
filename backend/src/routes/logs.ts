import { Router, Request, Response, NextFunction } from 'express'
import fs from 'fs'
import net from 'net'
import tls from 'tls'
import path from 'path'
import { Resolver } from 'dns/promises'
import { loadCustomConfig, saveCustomConfig } from '../config/loader'
import { BootstrapDnsSchema, ClientDoHResolversSchema, ConditionalUpstreamsSchema, UpstreamAliasesSchema, UpstreamRoutesSchema, UpstreamSchema, UpstreamStrategySchema } from '../config/schema'
import { getRecentLogs, streamLogsSSE, clearLogs } from '../services/logService'
import { queryPersistedLogs, clearPersistedLogs } from '../services/logStore'
import { triggerBlockyReload } from '../services/blockyService'

const router = Router()
const LOG_DIR = process.env.LOG_DIR ?? path.join(process.env.CONFIG_DIR ?? path.join(process.cwd(), '..', 'config'), 'logs')

async function probeUpstream(upstream: string) {
  const checkedAt = new Date().toISOString()
  const startedAt = Date.now()
  const dohUrl = /^https:\/\//i.test(upstream) ? new URL(upstream) : undefined
  const dot = /^tcp-tls:([^:]+)(?::(\d+))?$/.exec(upstream)
  if (dohUrl || dot) {
    const address = (dohUrl?.hostname ?? dot?.[1] ?? '').replace(/^\[|\]$/g, '')
    const port = Number(dohUrl?.port || dot?.[2] || (dohUrl ? 443 : 853))
    const result = await new Promise<{ ok: boolean; detail: string }>((resolve) => {
      const socket = tls.connect({ host: address, port, servername: address })
      const timeout = setTimeout(() => {
        socket.destroy()
        resolve({ ok: false, detail: 'Secure connection timed out' })
      }, 3000)
      socket.once(dohUrl ? 'connect' : 'secureConnect', () => {
        clearTimeout(timeout)
        socket.end()
        resolve({ ok: true, detail: dohUrl ? 'HTTPS TLS connection reachable; DNS response not queried' : 'TLS connection reachable; DNS response not queried' })
      })
      socket.once('error', (error) => {
        clearTimeout(timeout)
        resolve({ ok: false, detail: error.message })
      })
    })
    return { upstream, checkedAt, ...result, latencyMs: Date.now() - startedAt }
  }

  const protocol = /^(tcp\+udp|udp|tcp):/.exec(upstream)?.[1] ?? 'udp'
  const addressAndPort = upstream.replace(/^(tcp\+udp|udp|tcp):/, '')
  const [address, portText] = addressAndPort.split(':')
  const port = Number(portText || 53)

  if (protocol === 'tcp') {
    const result = await new Promise<{ ok: boolean; detail: string }>((resolve) => {
      const socket = net.createConnection({ host: address, port })
      const timeout = setTimeout(() => {
        socket.destroy()
        resolve({ ok: false, detail: 'TCP connection timed out' })
      }, 3000)
      socket.once('connect', () => {
        clearTimeout(timeout)
        socket.end()
        resolve({ ok: true, detail: 'TCP port reachable; DNS response not queried' })
      })
      socket.once('error', (error) => {
        clearTimeout(timeout)
        resolve({ ok: false, detail: error.message })
      })
    })
    return { upstream, checkedAt, ...result, latencyMs: Date.now() - startedAt }
  }

  const resolver = new Resolver()
  resolver.setServers([`${address}:${port}`])
  let timeout: ReturnType<typeof setTimeout> | undefined
  const result = await Promise.race([
    resolver.resolve4('example.com').then(
      () => ({ ok: true, detail: 'DNS query succeeded' }),
      (error: NodeJS.ErrnoException) => ({
        ok: error.code === 'ENOTFOUND' || error.code === 'ENODATA',
        detail: error.code === 'ENOTFOUND' || error.code === 'ENODATA' ? 'DNS server responded without an A record' : error.message,
      }),
    ),
    new Promise<{ ok: boolean; detail: string }>((resolve) => {
      timeout = setTimeout(() => {
        resolver.cancel()
        resolve({ ok: false, detail: 'DNS query timed out' })
      }, 3000)
    }),
  ])
  if (timeout) clearTimeout(timeout)
  return { upstream, checkedAt, ...result, latencyMs: Date.now() - startedAt }
}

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

    const clientNames = loadCustomConfig().clientNames
    const persisted = await queryPersistedLogs(filters)
    if (persisted.length > 0) {
      res.json(persisted.map((entry) => ({ ...entry, clientName: clientNames[entry.clientIP] })))
      return
    }

    // Fallback for startup/demo before persistence is initialized.
    const inMemory = getRecentLogs(filters)
    res.json(inMemory.map((entry) => ({ ...entry, clientName: clientNames[entry.clientIP] })))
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
  res.json({
    upstreams: config.upstreams ?? [],
    upstreamStrategy: config.upstreamStrategy,
    clientDoHResolvers: config.clientDoHResolvers ?? [],
    upstreamRoutes: config.upstreamRoutes ?? [],
    conditionalUpstreams: config.conditionalUpstreams ?? [],
    upstreamAliases: config.upstreamAliases ?? {},
    bootstrapDns: config.bootstrapDns ?? [],
  })
})

router.get('/upstreams/health', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const upstreams = loadCustomConfig().upstreams ?? []
    res.json(await Promise.all(upstreams.map(probeUpstream)))
  } catch (err) {
    next(err)
  }
})

// PUT /api/logs/upstreams — save upstream list (max 5)
router.put('/upstreams', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const upstreams = UpstreamSchema.parse(req.body?.upstreams)
    const config = loadCustomConfig()
    const upstreamAliases = req.body?.upstreamAliases === undefined
      ? config.upstreamAliases
      : UpstreamAliasesSchema.parse(req.body.upstreamAliases)
    const bootstrapDns = req.body?.bootstrapDns === undefined
      ? config.bootstrapDns
      : BootstrapDnsSchema.parse(req.body.bootstrapDns)
    const upstreamRoutes = req.body?.upstreamRoutes === undefined
      ? config.upstreamRoutes
      : UpstreamRoutesSchema.parse(req.body.upstreamRoutes)
    const conditionalUpstreams = req.body?.conditionalUpstreams === undefined
      ? config.conditionalUpstreams
      : ConditionalUpstreamsSchema.parse(req.body.conditionalUpstreams)
    const clientDoHResolvers = req.body?.clientDoHResolvers === undefined
      ? config.clientDoHResolvers
      : ClientDoHResolversSchema.parse(req.body.clientDoHResolvers)
    const upstreamStrategy = req.body?.upstreamStrategy === undefined
      ? config.upstreamStrategy
      : req.body.upstreamStrategy === null || req.body.upstreamStrategy === ''
        ? undefined
        : UpstreamStrategySchema.parse(req.body.upstreamStrategy)
    config.upstreams = upstreams
    config.upstreamStrategy = upstreamStrategy
    config.clientDoHResolvers = clientDoHResolvers
    config.upstreamRoutes = upstreamRoutes
    config.conditionalUpstreams = conditionalUpstreams
    config.upstreamAliases = Object.fromEntries(
      Object.entries(upstreamAliases).filter(([upstream]) => upstreams.includes(upstream)),
    )
    config.bootstrapDns = bootstrapDns
    saveCustomConfig(config)
    const reload = await triggerBlockyReload()
    res.json({ upstreams, upstreamStrategy, clientDoHResolvers, upstreamRoutes, conditionalUpstreams, upstreamAliases: config.upstreamAliases, bootstrapDns, reload })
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
  }, loadCustomConfig().clientNames)
})

export default router
