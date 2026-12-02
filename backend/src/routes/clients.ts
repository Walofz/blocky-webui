import net from 'net'
import { Router, Request, Response, NextFunction } from 'express'
import { z } from 'zod'
import { loadCustomConfig, saveCustomConfig } from '../config/loader'

const router = Router()
const ClientNamesPayloadSchema = z.object({
  clientNames: z.record(z.string().trim().min(1, 'Client name is required')),
})

router.get('/', (_req: Request, res: Response) => {
  res.json(loadCustomConfig().clientNames)
})

router.put('/', (req: Request, res: Response, next: NextFunction) => {
  try {
    const { clientNames } = ClientNamesPayloadSchema.parse(req.body)
    const invalidClients = Object.keys(clientNames).filter((clientIP) => net.isIP(clientIP) === 0)
    if (invalidClients.length > 0) {
      res.status(400).json({ error: `Invalid client IP address(es): ${invalidClients.join(', ')}` })
      return
    }

    const config = loadCustomConfig()
    config.clientNames = Object.fromEntries(
      Object.entries(clientNames).map(([clientIP, name]) => [clientIP, name.trim()]),
    )
    saveCustomConfig(config)
    res.json(config.clientNames)
  } catch (err) {
    next(err)
  }
})

export default router