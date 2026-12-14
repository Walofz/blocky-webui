import { Router, Request, Response, NextFunction } from 'express'
import { getBlockyVersionInfo } from '../services/versionService'

const router = Router()

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const refresh = req.query.refresh === 'true' || req.query.refresh === '1'
    res.json(await getBlockyVersionInfo(refresh))
  } catch (err) {
    next(err)
  }
})

export default router
