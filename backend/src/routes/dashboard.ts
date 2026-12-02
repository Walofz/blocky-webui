import { Router, Request, Response } from 'express'
import { loadCustomConfig } from '../config/loader'
import { getBlockyStatus } from '../services/blockyService'
import { queryDashboardLogSummary } from '../services/logStore'

const router = Router()

// GET /api/dashboard
router.get('/', async (_req: Request, res: Response) => {
  const config = loadCustomConfig()
  const status = await getBlockyStatus()
  const logSummary = await queryDashboardLogSummary()

  // ─── Groups health ────────────────────────────────────────────────────────
  const groupsHealth = config.groups.map((g) => ({
    name: g.name,
    adsProfile: g.adsProfiles.join(', '),
    clientCount: g.clients.length,
    profile: config.adsProfiles.find((p) => p.name === g.adsProfiles[0]),
  }))

  res.json({
    stats: logSummary.stats,
    topBlockedDomains: logSummary.topBlockedDomains,
    topClients: logSummary.topClients.map((client) => ({
      ...client,
      name: config.clientNames[client.ip],
    })),
    timelines: logSummary.timelines,
    groupsHealth,
    system: status,
    configSummary: {
      adsProfileCount: config.adsProfiles.length,
      groupCount: config.groups.length,
      dnsRecordCount: config.dnsRecords.length,
    },
  })
})

export default router
