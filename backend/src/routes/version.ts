import { Router, Request, Response, NextFunction } from 'express'
import { getBlockyVersionInfo } from '../services/versionService'
import { updateBlockyContainer } from '../services/blockyUpdateService'

const router = Router()

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const refresh = req.query.refresh === 'true' || req.query.refresh === '1'
    res.json(await getBlockyVersionInfo(refresh))
  } catch (err) {
    next(err)
  }
})

router.post('/update', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await updateBlockyContainer()
    const status = result.ok ? 200 : result.message.includes('Docker socket is unavailable') ? 503 : 502
    res.status(status).json(result)
  } catch (err) {
    next(err)
  }
})

export default router
