import fs from 'fs'
import path from 'path'
import yaml from 'js-yaml'
import { CustomConfig } from '../config/schema'
import { normalizeClientGroupsBlock } from './clientGroups'

interface BlockyConfig {
  blocking?: {
    denylists?: Record<string, string[]>
    allowlists?: Record<string, string[]>
    blackLists?: Record<string, string[]>
    clientGroupsBlock?: Record<string, string[]>
    blockType?: string
  }
  customDNS?: {
    mapping?: Record<string, string>
    rewrite?: Record<string, string>
  }
  conditional?: {
    fallbackUpstream?: boolean
    mapping?: Record<string, string>
  }
  upstreams?: {
    groups?: Record<string, string[]>
  }
  bootstrapDns?: Array<{ upstream?: string; ips?: string[]; resolvFile?: string }>
  statistics?: Record<string, unknown>
  [key: string]: unknown
}

const URL_SCHEME_RE = /^[a-z][a-z0-9+.-]*:\/\//i
const WINDOWS_ABS_PATH_RE = /^[a-zA-Z]:[\\/]/
const REGEX_LITERAL_RE = /^\/.*\/[a-z]*$/i

function isExternalListSource(entry: string): boolean {
  if (URL_SCHEME_RE.test(entry)) return true
  if (WINDOWS_ABS_PATH_RE.test(entry)) return true
  if (entry.startsWith('./') || entry.startsWith('../') || entry.startsWith('.\\') || entry.startsWith('..\\')) return true
  if (entry.startsWith('~/') || entry.startsWith('~\\')) return true
  if (entry.startsWith('\\')) return true
  if (entry.startsWith('/') && !REGEX_LITERAL_RE.test(entry)) return true
  return false
}

function normalizeProfileSources(profileType: 'block' | 'allow', blocklists: string[]): string[] {
  const normalized = blocklists
    .map((entry) => entry.replace(/\r/g, '').trim())
    .filter((entry) => entry.length > 0)

  const sources: string[] = []
  const inlineEntries: string[] = []

  for (const entry of normalized) {
    if (entry.includes('\n')) {
      sources.push(`${entry}\n`)
      continue
    }

    if (profileType === 'allow' && !isExternalListSource(entry)) {
      inlineEntries.push(entry)
      continue
    }

    sources.push(entry)
  }

  if (inlineEntries.length > 0) {
    sources.push(`${inlineEntries.join('\n')}\n`)
  }

  return sources
}

function resolveProfileLists(profile: { type?: 'block' | 'allow'; blocklists: string[]; allowlists?: string[] }): { blocklists: string[]; allowlists: string[] } {
  const blocklists = Array.isArray(profile.blocklists) ? profile.blocklists : []
  if (Array.isArray(profile.allowlists)) {
    return { blocklists, allowlists: profile.allowlists }
  }

  if (profile.type === 'allow') {
    return { blocklists: [], allowlists: blocklists }
  }

  return { blocklists, allowlists: [] }
}

export function generateBlockyConfig(custom: CustomConfig, configDir: string): string {
  const basePath = path.join(configDir, 'config.yaml')
  const outPath = path.join(configDir, 'config.generated.yaml')

  let base: BlockyConfig = {}
  if (fs.existsSync(basePath)) {
    base = yaml.load(fs.readFileSync(basePath, 'utf8')) as BlockyConfig
  }

  // blocking.denylists / blocking.allowlists — one entry per ads profile
  // supports Blocky definition sources: URL, file path, inline definition, regex, domain
  const denylists: Record<string, string[]> = {}
  const allowlists: Record<string, string[]> = {}

  for (const profile of custom.adsProfiles) {
    const profileLists = resolveProfileLists(profile)
    const denySources = normalizeProfileSources('block', profileLists.blocklists)
    const allowSources = normalizeProfileSources('allow', profileLists.allowlists)

    if (denySources.length > 0) {
      denylists[profile.name] = denySources
    }
    if (allowSources.length > 0) {
      allowlists[profile.name] = allowSources
    }
  }

  // blocking.clientGroupsBlock — map clients → profile names
  const clientGroupsBlock: Record<string, string[]> = {}
  for (const group of custom.groups) {
    const profileNames = Array.from(new Set(group.adsProfiles))
    if (profileNames.length === 0) {
      continue
    }

    if (group.clients.length === 0) {
      clientGroupsBlock['default'] = profileNames
    } else {
      for (const client of group.clients) {
        clientGroupsBlock[client] = profileNames
      }
    }
  }

  const normalizedClientGroupsBlock = normalizeClientGroupsBlock(clientGroupsBlock)

  // customDNS.mapping (A/AAAA) and customDNS.rewrite (CNAME)
  const mapping: Record<string, string> = {}
  const rewrite: Record<string, string> = {}
  for (const rec of custom.dnsRecords) {
    if (rec.type === 'A' || rec.type === 'AAAA') {
      mapping[rec.domain] = rec.address
    } else if (rec.type === 'CNAME') {
      rewrite[rec.domain] = rec.target
    }
  }

  // conditional.mapping — domain (and its subdomains) → resolvers, comma-separated as Blocky expects
  const conditionalMapping: Record<string, string> = {}
  for (const rule of custom.conditionalUpstreams) {
    conditionalMapping[rule.domain] = rule.upstreams.join(',')
  }

  const generated: BlockyConfig = {
    ...base,
    blocking: {
      ...(base.blocking ?? {}),
      denylists: Object.keys(denylists).length > 0 ? denylists : undefined,
      allowlists: Object.keys(allowlists).length > 0 ? allowlists : undefined,
      clientGroupsBlock: normalizedClientGroupsBlock,
      blockType: base.blocking?.blockType ?? 'nxDomain',
    },
    customDNS: {
      ...(base.customDNS ?? {}),
      ...(Object.keys(mapping).length > 0 ? { mapping } : {}),
      ...(Object.keys(rewrite).length > 0 ? { rewrite } : {}),
    },
    ...(Object.keys(conditionalMapping).length > 0
      ? {
          conditional: {
            ...(base.conditional ?? {}),
            mapping: { ...(base.conditional?.mapping ?? {}), ...conditionalMapping },
          },
        }
      : {}),
    ...(custom.upstreams.length > 0 || custom.upstreamRoutes.length > 0
      ? {
          upstreams: {
            ...(base.upstreams ?? {}),
            ...(custom.upstreamStrategy ? { strategy: custom.upstreamStrategy } : {}),
            groups: {
              ...(base.upstreams?.groups ?? {}),
              ...(custom.upstreams.length > 0 ? { default: custom.upstreams } : {}),
              ...Object.fromEntries(custom.upstreamRoutes.map((route) => [
                route.client,
                route.upstreams,
              ])),
            },
          },
        }
      : {}),
    ...(custom.bootstrapDns.length > 0 ? { bootstrapDns: custom.bootstrapDns } : {}),
    ...(custom.statisticsEnabled !== undefined
      ? { statistics: { ...(base.statistics ?? {}), enable: custom.statisticsEnabled } }
      : {}),
  }

  const header = [
    `# AUTO-GENERATED — do not edit`,
    `# Source: custom.yaml v${custom.version}  |  Generated: ${new Date().toISOString()}`,
    `# Regenerate: cd backend && npm run generate`,
    '',
  ].join('\n')

  const content = header + yaml.dump(generated, { lineWidth: 120, quotingType: '"' })
  const tmpPath = outPath + '.tmp'
  fs.writeFileSync(tmpPath, content, 'utf8')
  fs.renameSync(tmpPath, outPath)

  console.log(`[generate] config.generated.yaml written (v${custom.version})`)
  return outPath
}
