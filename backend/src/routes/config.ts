import fs from 'fs'
import path from 'path'
import yaml from 'js-yaml'
import { Router, Request, Response, NextFunction } from 'express'
import { CustomConfigSchema } from '../config/schema'
import { CONFIG_HISTORY_DIR, CUSTOM_YAML, loadCustomConfig, saveCustomConfig } from '../config/loader'
import { triggerBlockyReload } from '../services/blockyService'

const router = Router()

function parseConfigWithResolvers(value: unknown) {
  const config = CustomConfigSchema.parse(value)
  if (!value || typeof value !== 'object' || !Object.prototype.hasOwnProperty.call(value, 'clientDoHResolvers')) {
    config.clientDoHResolvers = loadCustomConfig().clientDoHResolvers
  }
  return config
}

// GET /api/config
router.get('/', (_req: Request, res: Response) => {
  const config = loadCustomConfig()
  res.json(config)
})

// GET /api/config/export
router.get('/export', (_req: Request, res: Response) => {
  const fileName = 'custom.yaml'
  const content = yaml.dump(loadCustomConfig(), { lineWidth: 120, quotingType: '"' })

  res.setHeader('Content-Type', 'application/x-yaml; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`)
  res.send(content)
})

router.get('/history', (_req: Request, res: Response) => {
  if (!fs.existsSync(CONFIG_HISTORY_DIR)) {
    res.json([])
    return
  }

  const history = fs.readdirSync(CONFIG_HISTORY_DIR)
    .filter((name) => /^\d+-\d+-\d+\.yaml$/.test(name))
    .sort()
    .reverse()
    .map((name) => ({
      id: name,
      createdAt: new Date(Number(name.split('-')[0])).toISOString(),
      size: fs.statSync(path.join(CONFIG_HISTORY_DIR, name)).size,
    }))

  res.json(history)
})

router.post('/history/:id/restore', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id
    if (!/^\d+-\d+-\d+\.yaml$/.test(id)) {
      res.status(400).json({ error: 'Invalid config history id' })
      return
    }

    const snapshotPath = path.join(CONFIG_HISTORY_DIR, id)
    if (!fs.existsSync(snapshotPath)) {
      res.status(404).json({ error: 'Config history entry not found' })
      return
    }

    const parsed = parseConfigWithResolvers(yaml.load(fs.readFileSync(snapshotPath, 'utf8')))
    saveCustomConfig(parsed)
    const reload = await triggerBlockyReload()
    res.json({ restored: id, reload })
  } catch (err) {
    next(err)
  }
})

// POST /api/config/import
router.post('/import', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const content = typeof req.body?.content === 'string' ? req.body.content : ''
    if (!content.trim()) {
      res.status(400).json({ error: 'Import payload must include non-empty YAML content' })
      return
    }

    const parsed = yaml.load(content)
    const config = parseConfigWithResolvers(parsed)

    saveCustomConfig(config)
    const reload = await triggerBlockyReload()

    res.json({ imported: true, reload })
  } catch (err) {
    next(err)
  }
})

export default router
