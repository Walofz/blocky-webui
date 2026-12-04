import { Router, Request, Response, NextFunction } from 'express'
import { loadCustomConfig, saveCustomConfig } from '../config/loader'
import { ListUpdateScheduleSchema } from '../config/schema'
import { configureListUpdateSchedule, getListUpdateStatus, runListRefresh } from '../services/listUpdateScheduler'

const router = Router()

router.get('/schedule', (_req: Request, res: Response) => {
  res.json(getListUpdateStatus())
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