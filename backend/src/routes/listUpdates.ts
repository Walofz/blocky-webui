import fs from 'fs'
import path from 'path'
import yaml from 'js-yaml'
import { Router, Request, Response, NextFunction } from 'express'
import { z } from 'zod'
import { CONFIG_DIR, loadCustomConfig, saveCustomConfig } from '../config/loader'
import { ListUpdateScheduleSchema } from '../config/schema'
import { getBlockyListCounts, triggerBlockyReload } from '../services/blockyService'
import { configureListUpdateSchedule, getListUpdateStatus, runListRefresh } from '../services/listUpdateScheduler'

const router = Router()
const StatisticsToggleSchema = z.object({ enabled: z.boolean() })

function readStaticStatisticsEnabled(): boolean {
  const configPath = path.join(CONFIG_DIR, 'config.yaml')
  if (!fs.existsSync(configPath)) return false
  try {
    const config = yaml.load(fs.readFileSync(configPath, 'utf8')) as { statistics?: { enable?: unknown } } | undefined
    return config?.statistics?.enable === true
  } catch {
    return false
  }
}

router.get('/schedule', (_req: Request, res: Response) => {
  res.json(getListUpdateStatus())
})

router.get('/counts', async (_req: Request, res: Response) => {
  res.json(await getBlockyListCounts())
})

router.get('/statistics', (_req: Request, res: Response) => {
  const configured = loadCustomConfig().statisticsEnabled
  res.json({
    enabled: configured ?? readStaticStatisticsEnabled(),
    managed: configured !== undefined,
  })
})

router.put('/statistics', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { enabled } = StatisticsToggleSchema.parse(req.body)
    const config = loadCustomConfig()
    config.statisticsEnabled = enabled
    saveCustomConfig(config)
    const reload = await triggerBlockyReload()
    res.json({ enabled, managed: true, reload })
  } catch (err) {
    next(err)
  }
})

router.put('/schedule', (req: Request, res: Response, next: NextFunction) => {
  try {
    const schedule = ListUpdateScheduleSchema.parse(req.body?.schedule)
    const config = loadCustomConfig()
    config.listUpdateSchedule = schedule
    saveCustomConfig(config)
    configureListUpdateSchedule(schedule)
    res.json(getListUpdateStatus())
  } catch (err) {
    next(err)
  }
})

router.post('/refresh', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await runListRefresh()
    res.status(result.ok ? 200 : result.message.includes('already in progress') ? 409 : 502).json({
      ...result,
      ...getListUpdateStatus(),
    })
  } catch (err) {
    next(err)
  }
})

export default router