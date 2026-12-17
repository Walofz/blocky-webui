import fs from 'fs'
import path from 'path'
import yaml from 'js-yaml'
import { ClientDoHResolver, ClientDoHResolversSchema, CustomConfig, CustomConfigSchema, DEFAULT_BOOTSTRAP_DNS, validateCustomConfig } from './schema'
import { generateBlockyConfig } from '../services/generateService'

const CONFIG_DIR = process.env.CONFIG_DIR ?? path.join(process.cwd(), '..', 'config')
const CUSTOM_YAML = path.join(CONFIG_DIR, 'custom.yaml')
const ROUTING_DOH_YAML = path.join(CONFIG_DIR, 'routing-doh.yaml')
const CONFIG_HISTORY_DIR = path.join(CONFIG_DIR, 'history')
let historySequence = 0

const defaultConfig: CustomConfig = {
  version: 1,
  adsProfiles: [],
  groups: [],
  clientNames: {},
  upstreams: [],
  clientDoHResolvers: [],
  upstreamRoutes: [],
  conditionalUpstreams: [],
  upstreamAliases: {},
  bootstrapDns: DEFAULT_BOOTSTRAP_DNS.map((entry) => ({ ...entry })),
  listUpdateSchedule: { enabled: false, cronExpression: '0 3 * * *' },
  dnsRecords: [],
}

function loadClientDoHResolvers(fallback: ClientDoHResolver[] = []): ClientDoHResolver[] {
  if (!fs.existsSync(ROUTING_DOH_YAML)) return fallback
  try {
    return ClientDoHResolversSchema.parse(yaml.load(fs.readFileSync(ROUTING_DOH_YAML, 'utf8')))
  } catch (err) {
    console.error('[config] Failed to parse routing-doh.yaml:', err)
    return fallback
  }
}

function saveClientDoHResolvers(resolvers: ClientDoHResolver[]): void {
  const tmpPath = ROUTING_DOH_YAML + '.tmp'
  fs.writeFileSync(tmpPath, yaml.dump(resolvers, { lineWidth: 120, quotingType: '"' }), 'utf8')
  fs.renameSync(tmpPath, ROUTING_DOH_YAML)
}

export function loadCustomConfig(): CustomConfig {
  if (!fs.existsSync(CUSTOM_YAML)) {
    return { ...defaultConfig, clientDoHResolvers: loadClientDoHResolvers() }
  }
  try {
    const raw = fs.readFileSync(CUSTOM_YAML, 'utf8')
    const parsed = yaml.load(raw)
    const config = CustomConfigSchema.parse(parsed)
    return { ...config, clientDoHResolvers: loadClientDoHResolvers(config.clientDoHResolvers) }
  } catch (err) {
    console.error('[config] Failed to parse custom.yaml:', err)
    return { ...defaultConfig }
  }
}

export function saveCustomConfig(config: CustomConfig): void {
  // Cross-field validation
  const errors = validateCustomConfig(config)
  if (errors.length > 0) {
    throw new ValidationError(errors)
  }

  // Ensure dir exists
  fs.mkdirSync(CONFIG_DIR, { recursive: true })

  // Atomic write: write to temp file then rename
  const tmpPath = CUSTOM_YAML + '.tmp'
  if (fs.existsSync(CUSTOM_YAML)) {
    fs.mkdirSync(CONFIG_HISTORY_DIR, { recursive: true })
    const snapshotName = `${Date.now()}-${process.pid}-${historySequence++}.yaml`
    const previousRaw = yaml.load(fs.readFileSync(CUSTOM_YAML, 'utf8'))
    const previousConfig = CustomConfigSchema.parse(previousRaw)
    const snapshotConfig = {
      ...previousConfig,
      clientDoHResolvers: loadClientDoHResolvers(previousConfig.clientDoHResolvers),
    }
    fs.writeFileSync(path.join(CONFIG_HISTORY_DIR, snapshotName), yaml.dump(snapshotConfig, { lineWidth: 120, quotingType: '"' }), 'utf8')
    const snapshots = fs.readdirSync(CONFIG_HISTORY_DIR)
      .filter((name) => /^\d+-\d+-\d+\.yaml$/.test(name))
      .sort()
    for (const expired of snapshots.slice(0, Math.max(0, snapshots.length - 50))) {
      fs.unlinkSync(path.join(CONFIG_HISTORY_DIR, expired))
    }
  }

  saveClientDoHResolvers(config.clientDoHResolvers)
  const { clientDoHResolvers: _clientDoHResolvers, ...storedConfig } = config
  const content = yaml.dump(storedConfig, { lineWidth: 120, quotingType: '"' })
  fs.writeFileSync(tmpPath, content, 'utf8')
  fs.renameSync(tmpPath, CUSTOM_YAML)

  // Auto-generate config.generated.yaml for Blocky
  generateBlockyConfig(config, CONFIG_DIR)
}

export class ValidationError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Validation failed:\n${issues.join('\n')}`)
    this.name = 'ValidationError'
  }
}

export { CUSTOM_YAML, CONFIG_DIR, CONFIG_HISTORY_DIR }
