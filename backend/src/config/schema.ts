import { z } from 'zod'
import cron from 'node-cron'
import { expandClientIdentifiers, isClientIpOrCidr, MAX_CLIENT_UPSTREAM_RULES } from './clientIdentifiers'

// ─── Ads Profile ──────────────────────────────────────────────────────────────

export const AdsProfileSchema = z.preprocess(
  (v) => {
    if (!v || typeof v !== 'object') return v
    const obj = v as { type?: unknown; blocklists?: unknown; allowlists?: unknown }
    if (obj.allowlists !== undefined) return v

    const blocklists = Array.isArray(obj.blocklists) ? obj.blocklists : []
    if (obj.type === 'allow') {
      return { ...obj, blocklists: [], allowlists: blocklists }
    }

    return { ...obj, blocklists, allowlists: [] }
  },
  z
    .object({
      name: z.string().min(1).regex(/^[a-zA-Z0-9_-]+$/, 'Profile name must be alphanumeric, dashes, underscores only'),
      blocklists: z.array(z.string().trim().min(1, 'Each source entry must not be empty')).default([]),
      allowlists: z.array(z.string().trim().min(1, 'Each source entry must not be empty')).default([]),
    }),
)
export type AdsProfile = z.infer<typeof AdsProfileSchema>

// ─── Group ────────────────────────────────────────────────────────────────────

export const GroupSchema = z.preprocess(
  (v) => {
    if (!v || typeof v !== 'object') return v
    const obj = v as { adsProfiles?: unknown; adsProfile?: unknown }
    if (obj.adsProfiles !== undefined) return v
    if (typeof obj.adsProfile === 'string' && obj.adsProfile.trim().length > 0) {
      return { ...obj, adsProfiles: [obj.adsProfile.trim()] }
    }
    return v
  },
  z.object({
    name: z.string().min(1).regex(/^[a-zA-Z0-9_-]+$/, 'Group name must be alphanumeric, dashes, underscores only'),
    adsProfiles: z.preprocess(
      (v) => {
        if (Array.isArray(v)) return v
        if (typeof v === 'string' && v.trim().length > 0) return [v.trim()]
        return v
      },
      z.array(z.string().min(1)).min(1, 'Group must reference at least one ads profile'),
    ),
    clients: z.array(z.string()).default([]),
  }),
)
export type Group = z.infer<typeof GroupSchema>

// ─── Upstreams ────────────────────────────────────────────────────────────────

const upstreamRegex = /^(?:(?:tcp\+udp|udp|tcp):)?(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?$/

function isSupportedUpstream(value: string): boolean {
  if (upstreamRegex.test(value)) return true
  if (/^tcp-tls:[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(value)) return true

  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.hostname.length > 0
  } catch {
    return false
  }
}

const UpstreamEntrySchema = z.string().trim().refine(isSupportedUpstream, {
  message: 'Upstream must be an IPv4 address, tcp-tls:host[:port], or an https:// DoH URL',
})

export const UpstreamSchema = z
  .array(UpstreamEntrySchema)
  .max(5, 'Upstream can have at most 5 entries')
  .transform((items) => Array.from(new Set(items)))

const UpstreamRouteInputSchema = z.preprocess(
  (value) => {
    if (!value || typeof value !== 'object') return value
    const route = value as { upstream?: unknown; upstreams?: unknown }
    if (route.upstreams === undefined && typeof route.upstream === 'string' && route.upstream.trim()) {
      return { ...route, upstreams: [route.upstream] }
    }
    return value
  },
  z.object({
    client: z.string().trim().min(1, 'Client is required'),
    upstreams: z
      .array(UpstreamEntrySchema)
      .min(1, 'Add at least one resolver')
      .max(5, 'A client can use at most 5 resolvers')
      .transform((items) => Array.from(new Set(items))),
  }),
)

export type UpstreamRoute = z.infer<typeof UpstreamRouteInputSchema>

export const UpstreamRouteSchema = UpstreamRouteInputSchema.refine(
  (route) => isClientIpOrCidr(route.client),
  { path: ['client'], message: 'Client must be an IP address or CIDR subnet' },
)

export const UpstreamRoutesSchema = z.array(z.unknown()).transform((items, ctx) => {
  const routes: UpstreamRoute[] = []

  items.forEach((item, index) => {
    const parsed = UpstreamRouteInputSchema.safeParse(item)
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [index, ...issue.path],
          message: issue.message,
        })
      }
      return
    }

    let clients: string[]
    try {
      clients = expandClientIdentifiers(parsed.data.client)
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [index, 'client'],
        message: err instanceof Error ? err.message : 'Invalid client identifier',
      })
      return
    }

    for (const client of clients) {
      routes.push({ client, upstreams: parsed.data.upstreams })
    }
  })

  if (routes.length > MAX_CLIENT_UPSTREAM_RULES) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `At most ${MAX_CLIENT_UPSTREAM_RULES} client upstream rules are allowed`,
    })
    return z.NEVER
  }

  return routes
})

export const ClientDoHResolverSchema = z.object({
  upstream: UpstreamEntrySchema,
  alias: z.string().trim().min(1, 'Alias is required').max(40, 'Alias must be 40 characters or fewer'),
})
export const ClientDoHResolversSchema = z.array(ClientDoHResolverSchema).max(32, 'At most 32 routing-only resolvers are allowed')
export type ClientDoHResolver = z.infer<typeof ClientDoHResolverSchema>

// ─── Conditional domain upstreams ─────────────────────────────────────────────
// Maps to Blocky's conditional.mapping: queries for the domain and its subdomains
// go to these resolvers. Accepts a domain (fritz.box) or a bare TLD/suffix (lan).

const conditionalDomainRegex = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/

export function normalizeConditionalDomain(value: string): string {
  return value.trim().toLowerCase().replace(/^\*\./, '').replace(/\.$/, '')
}

export const ConditionalUpstreamSchema = z.object({
  domain: z
    .string()
    .transform(normalizeConditionalDomain)
    .refine((value) => conditionalDomainRegex.test(value), 'Domain must be a valid domain name or TLD, e.g. fritz.box or lan'),
  upstreams: z
    .array(UpstreamEntrySchema)
    .min(1, 'Add at least one resolver')
    .max(3, 'A domain rule can use at most 3 routing-only resolvers')
    .transform((items) => Array.from(new Set(items))),
})
export const ConditionalUpstreamsSchema = z
  .array(ConditionalUpstreamSchema)
  .max(64, 'At most 64 conditional domain rules are allowed')
export type ConditionalUpstream = z.infer<typeof ConditionalUpstreamSchema>

export const UpstreamStrategySchema = z.enum(['parallel_best', 'random', 'strict'])
export type UpstreamStrategy = z.infer<typeof UpstreamStrategySchema>

export const UpstreamAliasesSchema = z.record(
  z.string().trim().min(1),
  z.string().trim().min(1, 'Alias is required').max(40, 'Alias must be 40 characters or fewer'),
)

export const BootstrapDnsEntrySchema = z.object({
  upstream: UpstreamEntrySchema.optional(),
  ips: z.array(z.string().ip()).optional(),
  resolvFile: z.string().trim().min(1).optional(),
}).superRefine((entry, context) => {
  if (entry.resolvFile) {
    if (entry.upstream || entry.ips?.length) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: 'resolvFile cannot be combined with upstream or ips' })
    }
    return
  }

  if (!entry.upstream) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'Provide an upstream or resolvFile' })
    return
  }

  let secureUpstreamHost: string | undefined
  if (/^https:\/\//i.test(entry.upstream)) {
    secureUpstreamHost = new URL(entry.upstream).hostname.replace(/^\[|\]$/g, '')
  } else {
    secureUpstreamHost = /^tcp-tls:(\[[^\]]+\]|[^:]+)(?::\d+)?$/.exec(entry.upstream)?.[1].replace(/^\[|\]$/g, '')
  }

  if (secureUpstreamHost && !z.string().ip().safeParse(secureUpstreamHost).success && !entry.ips?.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'Provide at least one bootstrap IP for a hostname-based DoH or DoT upstream' })
  }
})

export const BootstrapDnsSchema = z.array(BootstrapDnsEntrySchema).max(5, 'Bootstrap DNS can have at most 5 entries')
export type BootstrapDnsEntry = z.infer<typeof BootstrapDnsEntrySchema>
export const DEFAULT_BOOTSTRAP_DNS: BootstrapDnsEntry[] = [
  { upstream: '1.1.1.1' },
  { upstream: '8.8.8.8' },
]

export const ListUpdateScheduleSchema = z.object({
  enabled: z.boolean().default(false),
  cronExpression: z.string().trim().min(1).default('0 3 * * *').refine(cron.validate, 'Invalid cron expression'),
}).default({ enabled: false, cronExpression: '0 3 * * *' })
export type ListUpdateSchedule = z.infer<typeof ListUpdateScheduleSchema>

// ─── List Files ───────────────────────────────────────────────────────────────

export const ListFilePayloadSchema = z.object({
  fileName: z
    .string()
    .trim()
    .min(1, 'File name is required')
    .regex(/^[a-zA-Z0-9._-]+(?:\.txt)?$/, 'File name must contain only letters, numbers, dot, dash, underscore'),
  content: z.string(),
})
export type ListFilePayload = z.infer<typeof ListFilePayloadSchema>

export const ListFileNameSchema = z
  .string()
  .trim()
  .min(1, 'File name is required')
  .regex(/^[a-zA-Z0-9._-]+(?:\.txt)?$/, 'File name must contain only letters, numbers, dot, dash, underscore')

// ─── Custom DNS Records ───────────────────────────────────────────────────────

const domainRegex = /^(\*\.)?([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}$|^localhost$/
const ipv4Regex = /^(\d{1,3}\.){3}\d{1,3}$/
const ipv6Regex = /^([0-9a-fA-F]{0,4}:){2,7}[0-9a-fA-F]{0,4}$/

export const DnsARecordSchema = z.object({
  type: z.literal('A'),
  domain: z.string().regex(domainRegex, 'Invalid domain'),
  address: z.string().regex(ipv4Regex, 'Invalid IPv4 address'),
})

export const DnsAAAARecordSchema = z.object({
  type: z.literal('AAAA'),
  domain: z.string().regex(domainRegex, 'Invalid domain'),
  address: z.string().regex(ipv6Regex, 'Invalid IPv6 address'),
})

export const DnsCNAMERecordSchema = z.object({
  type: z.literal('CNAME'),
  domain: z.string().regex(domainRegex, 'Invalid domain'),
  target: z.string().regex(domainRegex, 'Invalid CNAME target domain'),
})

export const DnsRecordSchema = z.discriminatedUnion('type', [
  DnsARecordSchema,
  DnsAAAARecordSchema,
  DnsCNAMERecordSchema,
])
export type DnsRecord = z.infer<typeof DnsRecordSchema>

// ─── Full Custom Config ───────────────────────────────────────────────────────

export const CustomConfigSchema = z.object({
  version: z.number().int().default(1),
  adsProfiles: z.array(AdsProfileSchema).default([]),
  groups: z.array(GroupSchema).default([]),
  clientNames: z.record(z.string().trim().min(1)).default({}),
  upstreams: UpstreamSchema.default([]),
  upstreamStrategy: UpstreamStrategySchema.optional(),
  clientDoHResolvers: ClientDoHResolversSchema.default([]),
  upstreamRoutes: UpstreamRoutesSchema.default([]),
  conditionalUpstreams: ConditionalUpstreamsSchema.default([]),
  upstreamAliases: UpstreamAliasesSchema.default({}),
  bootstrapDns: BootstrapDnsSchema.default(DEFAULT_BOOTSTRAP_DNS),
  statisticsEnabled: z.boolean().optional(),
  listUpdateSchedule: ListUpdateScheduleSchema,
  dnsRecords: z.array(DnsRecordSchema).default([]),
})
export type CustomConfig = z.infer<typeof CustomConfigSchema>

// ─── Cross-field validation ───────────────────────────────────────────────────

export function validateCustomConfig(config: CustomConfig): string[] {
  const errors: string[] = []
  const profileNames = new Set(config.adsProfiles.map((p) => p.name))
  const groupNames = new Set(config.groups.map((g) => g.name))

  const seenUpstreamClients = new Set<string>()
  const defaultUpstreams = new Set(config.upstreams)
  const routingOnlyUpstreams = new Set<string>()
  for (const resolver of config.clientDoHResolvers) {
    if (defaultUpstreams.has(resolver.upstream)) {
      errors.push(`Routing-only resolver "${resolver.upstream}" must not also be in the default resolver list`)
    }
    if (routingOnlyUpstreams.has(resolver.upstream)) {
      errors.push(`Duplicate routing-only resolver: "${resolver.upstream}"`)
    }
    routingOnlyUpstreams.add(resolver.upstream)
  }

  for (const route of config.upstreamRoutes) {
    if (seenUpstreamClients.has(route.client)) {
      errors.push(`Duplicate upstream client rule: "${route.client}"`)
    }
    seenUpstreamClients.add(route.client)
    for (const upstream of route.upstreams) {
      if (!defaultUpstreams.has(upstream) && !routingOnlyUpstreams.has(upstream)) {
        errors.push(`Upstream client rule "${route.client}" references an unconfigured resolver "${upstream}"`)
      }
    }
  }

  // Groups reference existing profiles
  for (const group of config.groups) {
    for (const profileName of group.adsProfiles) {
      if (!profileNames.has(profileName)) {
        errors.push(`Group "${group.name}" references unknown ads profile "${profileName}"`)
      }
    }
  }

  // Ads profiles must have at least one list source (block or allow)
  for (const profile of config.adsProfiles) {
    const hasBlock = profile.blocklists.some((entry) => entry.trim().length > 0)
    const hasAllow = profile.allowlists.some((entry) => entry.trim().length > 0)
    if (!hasBlock && !hasAllow) {
      errors.push(`Profile "${profile.name}" must include at least one blocklist or allowlist entry`)
    }
  }

  // Duplicate profile names
  const seenProfiles = new Set<string>()
  for (const p of config.adsProfiles) {
    if (seenProfiles.has(p.name)) errors.push(`Duplicate ads profile name: "${p.name}"`)
    seenProfiles.add(p.name)
  }

  // Duplicate group names
  const seenGroups = new Set<string>()
  for (const g of config.groups) {
    if (seenGroups.has(g.name)) errors.push(`Duplicate group name: "${g.name}"`)
    seenGroups.add(g.name)
  }

  // DNS: detect CNAME loops (simple direct loop check)
  const cnameMap = new Map<string, string>()
  for (const rec of config.dnsRecords) {
    if (rec.type === 'CNAME') {
      cnameMap.set(rec.domain, rec.target)
    }
  }
  for (const [domain] of cnameMap) {
    const visited = new Set<string>()
    let current: string | undefined = domain
    while (current && cnameMap.has(current)) {
      if (visited.has(current)) {
        errors.push(`CNAME loop detected starting at "${domain}"`)
        break
      }
      visited.add(current)
      current = cnameMap.get(current)
    }
  }

  // DNS: group names in client lists should reference real groups (warn only)
  const allDomains = new Set(config.dnsRecords.map((r) => r.domain))
  for (const rec of config.dnsRecords) {
    if (rec.type === 'CNAME' && !allDomains.has(rec.target) && !rec.target.endsWith('.')) {
      // CNAME target doesn't exist locally — that's fine, it's an external target
    }
  }

  // Conditional domain rules: one rule per domain, using only routing-only resolvers
  const seenConditionalDomains = new Set<string>()
  for (const rule of config.conditionalUpstreams) {
    if (seenConditionalDomains.has(rule.domain)) errors.push(`Duplicate conditional domain rule: "${rule.domain}"`)
    seenConditionalDomains.add(rule.domain)
    for (const upstream of rule.upstreams) {
      if (!routingOnlyUpstreams.has(upstream)) {
        errors.push(`Domain rule "${rule.domain}" references an unknown routing-only resolver "${upstream}"`)
      }
    }
  }

  // Duplicate DNS domains with same type
  const dnsKeys = new Set<string>()
  for (const rec of config.dnsRecords) {
    const key = `${rec.type}:${rec.domain}`
    if (dnsKeys.has(key)) errors.push(`Duplicate DNS record: ${key}`)
    dnsKeys.add(key)
  }

  void groupNames // suppress unused warning
  return errors
}
