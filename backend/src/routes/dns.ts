import { Router, Request, Response, NextFunction } from 'express'
import { lookup, Resolver } from 'dns/promises'
import net from 'net'
import { loadCustomConfig, saveCustomConfig } from '../config/loader'
import { DnsRecordSchema } from '../config/schema'
import { triggerBlockyReload } from '../services/blockyService'

const router = Router()

router.post('/lookup', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const domain = typeof req.body?.domain === 'string'
      ? req.body.domain.trim().toLowerCase().replace(/\.$/, '')
      : ''
    const recordType = typeof req.body?.recordType === 'string' ? req.body.recordType.toUpperCase() : 'A'
    const validDomain = domain.length <= 253 && domain.length > 0 && domain.split('.').every((label: string) =>
      label.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label),
    )

    if (!validDomain || !['A', 'AAAA', 'CNAME'].includes(recordType)) {
      res.status(400).json({ error: 'Provide a valid domain and record type (A, AAAA, or CNAME)' })
      return
    }
    if (!process.env.BLOCKY_URL) {
      res.status(503).json({ error: 'BLOCKY_URL is not configured; DNS lookup requires a live Blocky instance' })
      return
    }

    const blockyHost = process.env.BLOCKY_DNS_HOST ?? new URL(process.env.BLOCKY_URL).hostname
    const blockyAddress = net.isIP(blockyHost) ? blockyHost : (await lookup(blockyHost)).address
    const configuredPort = Number(process.env.BLOCKY_DNS_PORT ?? 53)
    if (!Number.isInteger(configuredPort) || configuredPort < 1 || configuredPort > 65535) {
      res.status(500).json({ error: 'BLOCKY_DNS_PORT must be a valid TCP/UDP port' })
      return
    }

    const server = net.isIP(blockyAddress) === 6
      ? `[${blockyAddress}]:${configuredPort}`
      : `${blockyAddress}:${configuredPort}`
    const resolver = new Resolver()
    resolver.setServers([server])
    const startedAt = Date.now()
    const query = recordType === 'AAAA'
      ? resolver.resolve6(domain)
      : recordType === 'CNAME'
        ? resolver.resolveCname(domain)
        : resolver.resolve4(domain)
    let timeout: ReturnType<typeof setTimeout> | undefined
    const result = await Promise.race([
      query.then(
        (answers) => ({ ok: true, answers }),
        (error: NodeJS.ErrnoException) => ({ ok: false, answers: [], error: error.message, code: error.code }),
      ),
      new Promise<{ ok: false; answers: string[]; error: string }>((resolve) => {
        timeout = setTimeout(() => {
          resolver.cancel()
          resolve({ ok: false, answers: [], error: 'DNS lookup timed out' })
        }, 4000)
      }),
    ])
    if (timeout) clearTimeout(timeout)
    res.json({ domain, recordType, server, latencyMs: Date.now() - startedAt, ...result })
  } catch (err) {
    next(err)
  }
})

// GET /api/dns
router.get('/', (req: Request, res: Response) => {
  const config = loadCustomConfig()
  let records = config.dnsRecords

  if (req.query.type) {
    records = records.filter((r) => r.type === String(req.query.type).toUpperCase())
  }
  if (req.query.domain) {
    const q = String(req.query.domain).toLowerCase()
    records = records.filter((r) => r.domain.toLowerCase().includes(q))
  }

  res.json(records)
})

// POST /api/dns
router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const record = DnsRecordSchema.parse(req.body)
    const config = loadCustomConfig()

    // Check for duplicate
    const exists = config.dnsRecords.some(
      (r) => r.type === record.type && r.domain === record.domain
    )
    if (exists) {
      res.status(409).json({ error: `DNS ${record.type} record for "${record.domain}" already exists` })
      return
    }

    config.dnsRecords.push(record)
    saveCustomConfig(config)
    const reload = await triggerBlockyReload()
    res.status(201).json({ record, reload })
  } catch (err) {
    next(err)
  }
})

// PUT /api/dns/:type/:domain — update a specific record
router.put('/:type/:domain', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const record = DnsRecordSchema.parse(req.body)
    const config = loadCustomConfig()

    const type = req.params.type.toUpperCase()
    const domain = req.params.domain

    const idx = config.dnsRecords.findIndex((r) => r.type === type && r.domain === domain)
    if (idx === -1) {
      res.status(404).json({ error: 'DNS record not found' })
      return
    }

    config.dnsRecords[idx] = record
    saveCustomConfig(config)
    const reload = await triggerBlockyReload()
    res.json({ record, reload })
  } catch (err) {
    next(err)
  }
})

// DELETE /api/dns/:type/:domain
router.delete('/:type/:domain', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const config = loadCustomConfig()
    const type = req.params.type.toUpperCase()
    const domain = req.params.domain

    const idx = config.dnsRecords.findIndex((r) => r.type === type && r.domain === domain)
    if (idx === -1) {
      res.status(404).json({ error: 'DNS record not found' })
      return
    }

    config.dnsRecords.splice(idx, 1)
    saveCustomConfig(config)
    const reload = await triggerBlockyReload()
    res.json({ deleted: { type, domain }, reload })
  } catch (err) {
    next(err)
  }
})

// POST /api/dns/quick-allowlist
router.post('/quick-allowlist', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const domain = typeof req.body?.domain === 'string' ? req.body.domain.trim().toLowerCase().replace(/\.$/, '') : ''
    const profileName = typeof req.body?.profileName === 'string' ? req.body.profileName.trim() : ''
    if (!domain || !profileName) {
      res.status(400).json({ error: 'domain and profileName are required' })
      return
    }

    const config = loadCustomConfig()
    const profile = config.adsProfiles.find((item) => item.name === profileName)
    if (!profile) {
      res.status(404).json({ error: `Ads profile "${profileName}" not found` })
      return
    }

    if (!/^(localhost|(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,})$/.test(domain)) {
      res.status(400).json({ error: 'A valid domain is required' })
      return
    }

    if (profile.allowlists.includes(domain)) {
      res.json({ ok: true, domain, profileName, alreadyAllowed: true })
      return
    }

    profile.allowlists.push(domain)
    saveCustomConfig(config)
    const reload = await triggerBlockyReload()
    res.json({ ok: true, domain, profileName, alreadyAllowed: false, reload })
  } catch (err) {
    next(err)
  }
})

export default router
