import React, { useEffect, useState } from 'react'
import { Activity, Plus, Save, Trash2, X } from 'lucide-react'
import { BootstrapDnsEntry, ClientDoHResolver, ConditionalUpstream, logsApi, UpstreamAliases, UpstreamHealth, UpstreamRoute, UpstreamStrategy } from '../api/client'
import { expandClientIdentifiers, MAX_CLIENT_UPSTREAM_RULES } from '../utils/clientIdentifier'

const UPSTREAM_PRESETS = [
  'https://cloudflare-dns.com/dns-query',
  'tcp-tls:one.one.one.one:853',
  'https://dns.google/dns-query',
  'tcp-tls:dns.google:853',
  'https://dns.quad9.net/dns-query',
  'tcp-tls:dns.quad9.net:853',
  'https://dns.adguard-dns.com/dns-query',
  'tcp-tls:dns.adguard-dns.com:853',
]

function defaultAlias(upstream: string): string {
  if (/^https:\/\//i.test(upstream)) {
    try {
      return `${new URL(upstream).hostname} (DoH)`
    } catch {
      return upstream
    }
  }

  const dot = /^tcp-tls:(\[[^\]]+\]|[^:]+)(?::\d+)?$/i.exec(upstream)
  if (dot) return `${dot[1].replace(/^\[|\]$/g, '')} (DoT)`
  return upstream
}

function isSupportedUpstream(value: string): boolean {
  if (/^(?:(?:tcp\+udp|udp|tcp):)?(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?$/.test(value)) return true
  if (/^tcp-tls:[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(value)) return true
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

const CONDITIONAL_DOMAIN_RE = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/

function normalizeConditionalDomain(value: string): string {
  return value.trim().toLowerCase().replace(/^\*\./, '').replace(/\.$/, '')
}

function getErrorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'response' in error) {
    const response = (error as { response?: { data?: { error?: string; details?: string[]; issues?: string[] } } }).response
    const responseDetails = response?.data?.details ?? response?.data?.issues
    return responseDetails?.join(', ') ?? response?.data?.error ?? 'Unable to save upstream settings'
  }
  return 'Unable to save upstream settings'
}

export default function UpstreamSettings() {
  const [upstreams, setUpstreams] = useState<string[]>([])
  const [upstreamStrategy, setUpstreamStrategy] = useState<UpstreamStrategy | ''>('')
  const [clientDoHResolvers, setClientDoHResolvers] = useState<ClientDoHResolver[]>([])
  const [upstreamRoutes, setUpstreamRoutes] = useState<UpstreamRoute[]>([])
  const [conditionalUpstreams, setConditionalUpstreams] = useState<ConditionalUpstream[]>([])
  const [newConditionalDomain, setNewConditionalDomain] = useState('')
  const [newConditionalResolvers, setNewConditionalResolvers] = useState<string[]>([])
  const [aliases, setAliases] = useState<UpstreamAliases>({})
  const [bootstrapDns, setBootstrapDns] = useState<BootstrapDnsEntry[]>([])
  const [newUpstream, setNewUpstream] = useState('')
  const [newClientDoHEndpoint, setNewClientDoHEndpoint] = useState('')
  const [newClientDoHAlias, setNewClientDoHAlias] = useState('')
  const [newRouteClient, setNewRouteClient] = useState('')
  const [newRouteUpstream, setNewRouteUpstream] = useState('')
  const [bootstrapUpstream, setBootstrapUpstream] = useState('')
  const [bootstrapIps, setBootstrapIps] = useState('')
  const [bootstrapResolvFile, setBootstrapResolvFile] = useState('')
  const [health, setHealth] = useState<UpstreamHealth[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    logsApi.getUpstreamConfig().then((config) => {
      setUpstreams(config.upstreams)
      setUpstreamStrategy(config.upstreamStrategy ?? '')
      setClientDoHResolvers(config.clientDoHResolvers)
      setUpstreamRoutes(config.upstreamRoutes)
      setConditionalUpstreams(config.conditionalUpstreams ?? [])
      setAliases(config.upstreamAliases)
      setBootstrapDns(config.bootstrapDns)
    }).catch(() => {
      setError('Unable to load upstream settings')
    }).finally(() => setLoading(false))
  }, [])

  const addUpstream = (value: string) => {
    const upstream = value.trim()
    if (!upstream || upstreams.includes(upstream) || upstreams.length >= 5) return
    setUpstreams((current) => [...current, upstream])
    setAliases((current) => ({ ...current, [upstream]: current[upstream] ?? defaultAlias(upstream) }))
    setNewUpstream('')
    setError(null)
  }

  const removeUpstream = (upstream: string) => {
    setUpstreams((current) => current.filter((value) => value !== upstream))
    setUpstreamRoutes((current) => current
      .map((route) => ({ ...route, upstreams: route.upstreams.filter((value) => value !== upstream) }))
      .filter((route) => route.upstreams.length > 0))
    if (newRouteUpstream === upstream) setNewRouteUpstream('')
    setAliases((current) => {
      const next = { ...current }
      delete next[upstream]
      return next
    })
  }

  const addClientDoHResolver = () => {
    const endpoint = newClientDoHEndpoint.trim()
    const alias = newClientDoHAlias.trim()
    if (!isSupportedUpstream(endpoint) || !alias) {
      setError('Enter a valid resolver endpoint (IP, tcp-tls:host:port, or https:// DoH URL) and an alias')
      return
    }
    if (clientDoHResolvers.some((resolver) => resolver.upstream === endpoint) || upstreams.includes(endpoint)) {
      setError('This resolver is already configured')
      return
    }
    if (clientDoHResolvers.length >= 32) {
      setError('At most 32 routing-only resolvers are allowed')
      return
    }
    setClientDoHResolvers((current) => [...current, { upstream: endpoint, alias }])
    setNewClientDoHEndpoint('')
    setNewClientDoHAlias('')
    setError(null)
  }

  const removeClientDoHResolver = (upstream: string) => {
    setClientDoHResolvers((current) => current.filter((resolver) => resolver.upstream !== upstream))
    setUpstreamRoutes((current) => current
      .map((route) => ({ ...route, upstreams: route.upstreams.filter((value) => value !== upstream) }))
      .filter((route) => route.upstreams.length > 0))
    setConditionalUpstreams((current) => current
      .map((rule) => ({ ...rule, upstreams: rule.upstreams.filter((value) => value !== upstream) }))
      .filter((rule) => rule.upstreams.length > 0))
    setNewConditionalResolvers((current) => current.filter((value) => value !== upstream))
    if (newRouteUpstream === upstream) setNewRouteUpstream('')
  }

  const removeRouteResolver = (client: string, upstream: string) => {
    setUpstreamRoutes((current) => current
      .map((route) => route.client === client
        ? { ...route, upstreams: route.upstreams.filter((value) => value !== upstream) }
        : route)
      .filter((route) => route.upstreams.length > 0))
  }

  const addUpstreamRoute = () => {
    const input = newRouteClient.trim()
    if (!input || !newRouteUpstream) return

    let clients: string[]
    try {
      clients = expandClientIdentifiers(input)
    } catch (parseError) {
      setError(parseError instanceof Error ? parseError.message : 'Invalid client identifier')
      return
    }

    const routesByClient = new Map(upstreamRoutes.map((route) => [route.client, route]))
    const alreadyAssigned = new Set(
      clients.filter((client) => routesByClient.get(client)?.upstreams.includes(newRouteUpstream)),
    )
    const pendingClients = clients.filter((client) => !alreadyAssigned.has(client))

    if (pendingClients.length === 0) {
      setError(clients.length === 1
        ? `Resolver is already assigned to ${clients[0]}`
        : 'Resolver is already assigned to all selected clients')
      return
    }

    const fullClients = pendingClients.filter((client) => (routesByClient.get(client)?.upstreams.length ?? 0) >= 5)
    if (fullClients.length > 0) {
      setError(fullClients.length === 1
        ? 'A client can use at most 5 resolvers'
        : `A client can use at most 5 resolvers: ${fullClients.slice(0, 3).join(', ')}${fullClients.length > 3 ? ', ...' : ''}`)
      return
    }

    const newRuleCount = pendingClients.filter((client) => !routesByClient.has(client)).length
    if (upstreamRoutes.length + newRuleCount > MAX_CLIENT_UPSTREAM_RULES) {
      setError(`At most ${MAX_CLIENT_UPSTREAM_RULES} client upstream rules are allowed`)
      return
    }

    setUpstreamRoutes((current) => {
      const byClient = new Map(current.map((route) => [route.client, { ...route, upstreams: [...route.upstreams] }]))
      for (const client of pendingClients) {
        const existing = byClient.get(client)
        if (existing) {
          existing.upstreams.push(newRouteUpstream)
        } else {
          byClient.set(client, { client, upstreams: [newRouteUpstream] })
        }
      }
      return [...byClient.values()]
    })
    setNewRouteClient('')
    setError(null)
  }

  const toggleConditionalResolver = (upstream: string) => {
    setNewConditionalResolvers((current) => {
      if (current.includes(upstream)) return current.filter((value) => value !== upstream)
      return current.length >= 3 ? current : [...current, upstream]
    })
  }

  const addConditionalUpstream = () => {
    const domain = normalizeConditionalDomain(newConditionalDomain)
    if (!CONDITIONAL_DOMAIN_RE.test(domain)) {
      setError('Enter a valid domain or TLD, for example fritz.box or lan')
      return
    }
    if (newConditionalResolvers.length === 0 || newConditionalResolvers.length > 3) {
      setError('Select 1–3 routing-only resolvers')
      return
    }
    if (conditionalUpstreams.some((rule) => rule.domain === domain)) {
      setError(`A domain rule for ${domain} already exists`)
      return
    }
    if (conditionalUpstreams.length >= 64) {
      setError('At most 64 conditional domain rules are allowed')
      return
    }
    setConditionalUpstreams((current) => [...current, { domain, upstreams: newConditionalResolvers }])
    setNewConditionalDomain('')
    setNewConditionalResolvers([])
    setError(null)
  }

  const addBootstrapDns = () => {
    const upstream = bootstrapUpstream.trim()
    const resolvFile = bootstrapResolvFile.trim()
    const ips = bootstrapIps.split(',').map((ip) => ip.trim()).filter(Boolean)
    if (bootstrapDns.length >= 5 || (upstream && resolvFile)) return

    if (!upstream && !resolvFile && ips.length > 0) {
      const availableSlots = 5 - bootstrapDns.length
      setBootstrapDns((current) => [...current, ...ips.slice(0, availableSlots).map((ip) => ({ upstream: ip }))])
      setBootstrapIps(ips.length > availableSlots ? ips.slice(availableSlots).join(', ') : '')
      return
    }
    if (!upstream && !resolvFile) return

    setBootstrapDns((current) => [...current, resolvFile ? { resolvFile } : { upstream, ...(ips.length ? { ips } : {}) }])
    setBootstrapUpstream('')
    setBootstrapIps('')
    setBootstrapResolvFile('')
    setError(null)
  }

  const save = async () => {
    try {
      setSaving(true)
      setError(null)
      setNotice(null)
      const cleanAliases = Object.fromEntries(
        Object.entries(aliases)
          .map(([upstream, alias]) => [upstream, alias.trim()])
          .filter(([, alias]) => Boolean(alias)),
      )
      const saved = await logsApi.saveUpstreams(upstreams, cleanAliases, bootstrapDns, upstreamRoutes, clientDoHResolvers, upstreamStrategy || undefined, conditionalUpstreams)
      setUpstreams(saved.upstreams)
      setUpstreamStrategy(saved.upstreamStrategy ?? '')
      setClientDoHResolvers(saved.clientDoHResolvers)
      setUpstreamRoutes(saved.upstreamRoutes)
      setConditionalUpstreams(saved.conditionalUpstreams ?? [])
      setAliases(saved.upstreamAliases)
      setBootstrapDns(saved.bootstrapDns)
      if (!saved.reload.ok || /skipped|restart blocky to apply/i.test(saved.reload.message)) {
        setError(`Settings saved, but Blocky was not updated: ${saved.reload.message}`)
      } else {
        setNotice(saved.reload.message)
      }
    } catch (saveError) {
      setError(getErrorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  const checkHealth = async () => {
    try {
      setChecking(true)
      setHealth(await logsApi.checkUpstreamHealth())
      setError(null)
    } catch {
      setError('Unable to check upstream health')
    } finally {
      setChecking(false)
    }
  }

  const routeInputPreview = (() => {
    const input = newRouteClient.trim()
    if (!input) return null
    try {
      return { clients: expandClientIdentifiers(input), error: null as string | null }
    } catch (previewError) {
      return {
        clients: [] as string[],
        error: previewError instanceof Error ? previewError.message : 'Invalid client identifier',
      }
    }
  })()
  const previewClients = routeInputPreview?.clients ?? []
  const routesByPreviewClient = new Map(upstreamRoutes.map((route) => [route.client, route]))
  const pendingRouteAllAssigned = previewClients.length > 0 && previewClients.every((client) =>
    routesByPreviewClient.get(client)?.upstreams.includes(newRouteUpstream),
  )
  const pendingRouteFull = previewClients.some((client) => {
    const route = routesByPreviewClient.get(client)
    return Boolean(route && !route.upstreams.includes(newRouteUpstream) && route.upstreams.length >= 5)
  })

  return (
    <div className="mx-auto w-full max-w-5xl p-4 sm:p-6">
      <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">Upstream DNS</h1>
          <p className="mt-1 text-sm text-gray-500">Resolvers, display aliases, and bootstrap DNS</p>
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn-secondary justify-center" onClick={checkHealth} disabled={checking || loading || upstreams.length === 0}>
            <Activity size={15} /> {checking ? 'Checking…' : 'Check health'}
          </button>
          <button type="button" className="btn btn-primary justify-center" onClick={save} disabled={saving || loading}>
            <Save size={15} /> {saving ? 'Saving…' : 'Save settings'}
          </button>
        </div>
      </header>

      {error && <div role="alert" className="mb-4 rounded-md bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>}
      {notice && <div role="status" className="mb-4 rounded-md bg-green-50 px-4 py-2 text-sm text-green-700">{notice}</div>}

      <section className="card mb-5">
        <div className="mb-4 flex items-baseline justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Resolvers</h2>
            <p className="mt-1 text-sm text-gray-500">Choose up to five DNS upstreams. Secure anycast presets use the nearest available APAC/SEA location.</p>
          </div>
          <span className="text-sm tabular-nums text-gray-500">{upstreams.length}/5</span>
        </div>

        <div className="mb-4 flex flex-wrap gap-2">
          {UPSTREAM_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className="btn-secondary text-xs"
              title={preset}
              onClick={() => addUpstream(preset)}
              disabled={loading || upstreams.includes(preset) || upstreams.length >= 5}
            >
              <Plus size={12} /> {defaultAlias(preset)}
            </button>
          ))}
        </div>

        <div className="mb-4 flex flex-col gap-2 sm:flex-row">
          <input
            className="input min-w-0 flex-1 text-sm"
            aria-label="Custom upstream endpoint"
            placeholder="https://resolver.example/dns-query or tcp-tls:resolver.example:853"
            value={newUpstream}
            onChange={(event) => setNewUpstream(event.target.value)}
            disabled={loading}
          />
          <button type="button" className="btn-secondary justify-center" onClick={() => addUpstream(newUpstream)} disabled={loading || upstreams.length >= 5 || !newUpstream.trim()}>
            <Plus size={14} /> Add resolver
          </button>
        </div>

        {loading ? <p className="py-4 text-sm text-gray-500">Loading upstream settings…</p> : upstreams.length === 0 ? (
          <p className="py-4 text-sm text-gray-500">No custom upstreams configured. Blocky will use the static upstreams in config.yaml.</p>
        ) : (
          <ul className="divide-y divide-gray-100 dark:divide-gray-700">
            {upstreams.map((upstream) => (
              <li key={upstream} className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(12rem,0.7fr)_auto] sm:items-center">
                <div className="min-w-0">
                  <p className="truncate font-mono text-sm" title={upstream}>{upstream}</p>
                  <p className="text-xs text-gray-500">{defaultAlias(upstream)}</p>
                </div>
                <input
                  className="input text-sm"
                  aria-label={`Alias for ${upstream}`}
                  maxLength={40}
                  placeholder={defaultAlias(upstream)}
                  value={aliases[upstream] ?? ''}
                  onChange={(event) => setAliases((current) => ({ ...current, [upstream]: event.target.value }))}
                />
                <button type="button" className="btn-secondary justify-center" aria-label={`Remove ${upstream}`} onClick={() => removeUpstream(upstream)}>
                  <Trash2 size={14} /> Remove
                </button>
              </li>
            ))}
          </ul>
        )}

        {health.length > 0 && (
          <ul className="mt-3 divide-y divide-gray-100 border-t border-gray-200 text-sm dark:divide-gray-700">
            {health.map((item) => (
              <li key={item.upstream} className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="truncate font-mono" title={item.upstream}>{aliases[item.upstream] || defaultAlias(item.upstream)}</span>
                <span className={item.ok ? 'text-green-600' : 'text-red-600'}>
                  {item.ok ? `Reachable · ${item.latencyMs} ms` : `Unreachable · ${item.detail}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card mb-5">
        <div className="mb-3">
          <h2 className="text-lg font-semibold">Upstream strategy</h2>
          <p className="mt-1 text-sm text-gray-500">How Blocky picks among multiple resolvers in a group. This is a global setting for every client group.</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-[minmax(14rem,20rem)_minmax(0,1fr)] sm:items-center">
          <select
            className="input text-sm"
            aria-label="Upstream strategy"
            value={upstreamStrategy}
            onChange={(event) => setUpstreamStrategy(event.target.value as UpstreamStrategy | '')}
            disabled={loading}
          >
            <option value="">Inherit from config.yaml</option>
            <option value="parallel_best">parallel_best — race two, fastest wins</option>
            <option value="random">random — one random resolver per query</option>
            <option value="strict">strict — try resolvers in listed order</option>
          </select>
          <p className="text-xs text-gray-500">
            {upstreamStrategy === 'strict'
              ? 'Resolvers are tried in the listed order — put the primary first, then fallbacks.'
              : upstreamStrategy === 'random'
                ? 'Each query goes to one randomly chosen resolver; another is tried only if it fails.'
                : upstreamStrategy === 'parallel_best'
                  ? 'Two resolvers are queried in parallel and the fastest answer wins.'
                  : 'No override saved. Blocky uses the strategy from config.yaml (parallel_best by default).'}
          </p>
        </div>
      </section>

      <section className="card mb-5">
        <div className="mb-4">
          <h2 className="text-lg font-semibold">Routing-only resolvers</h2>
          <p className="mt-1 text-sm text-gray-500">Plain DNS, DoT, or DoH endpoints that are available for client routing and are not added to the default resolver group.</p>
        </div>

        <div className="grid gap-2 sm:grid-cols-[minmax(12rem,1fr)_minmax(10rem,0.6fr)_auto]">
          <input
            className="input text-sm"
            aria-label="Routing-only resolver endpoint"
            placeholder="1.1.1.1, tcp-tls:dns.google:853, or https://resolver/dns-query"
            value={newClientDoHEndpoint}
            onChange={(event) => setNewClientDoHEndpoint(event.target.value)}
            disabled={loading || clientDoHResolvers.length >= 32}
          />
          <input
            className="input text-sm"
            aria-label="Routing-only resolver alias"
            placeholder="Alias name"
            maxLength={40}
            value={newClientDoHAlias}
            onChange={(event) => setNewClientDoHAlias(event.target.value)}
            disabled={loading || clientDoHResolvers.length >= 32}
          />
          <button
            type="button"
            className="btn-secondary justify-center"
            onClick={addClientDoHResolver}
            disabled={loading || clientDoHResolvers.length >= 32 || !newClientDoHEndpoint.trim() || !newClientDoHAlias.trim()}
          >
            <Plus size={14} /> Add routing resolver
          </button>
        </div>

        {clientDoHResolvers.length > 0 && (
          <ul className="mt-3 divide-y divide-gray-100 border-t border-gray-200 text-sm dark:divide-gray-700 dark:border-gray-700">
            {clientDoHResolvers.map((resolver) => (
              <li key={resolver.upstream} className="grid gap-2 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,0.6fr)_auto] sm:items-center">
                <span className="min-w-0 truncate font-mono" title={resolver.upstream}>{resolver.upstream}</span>
                <input
                  className="input text-sm"
                  aria-label={`Alias for routing resolver ${resolver.upstream}`}
                  maxLength={40}
                  value={resolver.alias}
                  onChange={(event) => setClientDoHResolvers((current) => current.map((item) => item.upstream === resolver.upstream ? { ...item, alias: event.target.value } : item))}
                />
                <button
                  type="button"
                  className="btn-secondary justify-center"
                  aria-label={`Remove routing resolver ${resolver.alias}`}
                  onClick={() => removeClientDoHResolver(resolver.upstream)}
                >
                  <Trash2 size={14} /> Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card mb-5">
        <div className="mb-4 flex items-baseline justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Client routing</h2>
            <p className="mt-1 text-sm text-gray-500">Assign a resolver to a client IP, subnet, comma-separated list, or IP range. Only resolvers listed above are available here. An exact IP rule takes precedence over a matching subnet.</p>
          </div>
          <span className="text-sm tabular-nums text-gray-500">{upstreamRoutes.length}</span>
        </div>

        <div className="grid gap-2 sm:grid-cols-[minmax(12rem,1fr)_minmax(12rem,1fr)_auto]">
          <input
            className="input text-sm"
            aria-label="Client IP or subnet"
            placeholder="192.168.0.5, 192.168.10.1-8, or 192.168.0.0/24"
            value={newRouteClient}
            onChange={(event) => setNewRouteClient(event.target.value)}
            disabled={loading}
          />
          <select
            className="input text-sm"
            aria-label="Client upstream"
            value={newRouteUpstream}
            onChange={(event) => setNewRouteUpstream(event.target.value)}
            disabled={loading || upstreams.length === 0}
          >
            <option value="">Select resolver</option>
            {clientDoHResolvers.length > 0 && (
              <optgroup label="Routing-only resolvers">
                {clientDoHResolvers.map((resolver) => (
                  <option key={resolver.upstream} value={resolver.upstream}>{resolver.alias}</option>
                ))}
              </optgroup>
            )}
            {upstreams.length > 0 && (
              <optgroup label="Default resolvers">
                {upstreams.map((upstream) => (
                  <option key={upstream} value={upstream}>{aliases[upstream] || defaultAlias(upstream)}</option>
                ))}
              </optgroup>
            )}
          </select>
          <button
            type="button"
            className="btn-secondary whitespace-nowrap justify-center"
            onClick={addUpstreamRoute}
            disabled={loading || !newRouteClient.trim() || !newRouteUpstream || pendingRouteAllAssigned || pendingRouteFull}
          >
            <Plus size={14} /> Add routing rule
          </button>
        </div>

        <p className="mt-2 text-xs text-gray-500">Use commas for multiple clients and ranges like 192.168.10.1-8 (expanded to individual IP rules). Adding the same client again assigns another resolver (up to five).</p>
        {routeInputPreview && !routeInputPreview.error && routeInputPreview.clients.length > 1 && (
          <p className="mt-1 text-xs text-gray-500">
            Expands to {routeInputPreview.clients.length} client rules
            {routeInputPreview.clients.length > 6
              ? ` (${routeInputPreview.clients.slice(0, 6).join(', ')}, ...)`
              : `: ${routeInputPreview.clients.join(', ')}`}
          </p>
        )}

        {upstreams.length === 0 && clientDoHResolvers.length === 0 && <p className="mt-3 text-sm text-gray-500">Add a routing-only resolver or a default resolver before creating client routing rules.</p>}
        {upstreamRoutes.length > 0 && (
          <div className="mt-4 overflow-hidden rounded-md border border-gray-200 dark:border-gray-700">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                <tr>
                  <th className="px-3 py-2 text-left font-semibold">Client</th>
                  <th className="px-3 py-2 text-left font-semibold">Type</th>
                  <th className="px-3 py-2 text-left font-semibold">Resolver</th>
                  <th className="px-3 py-2 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                {upstreamRoutes.map((route) => {
                  const isSubnet = route.client.includes('/')
                  return (
                    <tr key={route.client} className="hover:bg-gray-50 dark:hover:bg-gray-800/50">
                      <td className="px-3 py-2 font-mono align-top">{route.client}</td>
                      <td className="px-3 py-2 align-top">
                        <span className={isSubnet ? 'badge-blue' : 'badge-gray'}>{isSubnet ? 'Subnet' : 'IP'}</span>
                      </td>
                      <td className="min-w-0 px-3 py-2">
                        <ul className="space-y-1.5">
                          {route.upstreams.map((upstream) => {
                            const routingOnly = clientDoHResolvers.find((resolver) => resolver.upstream === upstream)
                            const resolverLabel = routingOnly?.alias || aliases[upstream] || defaultAlias(upstream)
                            return (
                              <li key={upstream} className="flex items-start gap-2">
                                <div className="min-w-0 flex-1">
                                  <p className="truncate font-medium" title={upstream}>{resolverLabel}</p>
                                  {resolverLabel !== upstream && (
                                    <p className="truncate font-mono text-xs text-gray-500" title={upstream}>{upstream}</p>
                                  )}
                                </div>
                                {route.upstreams.length > 1 && (
                                  <button
                                    type="button"
                                    className="shrink-0 rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-red-600 dark:hover:bg-gray-700"
                                    aria-label={`Remove resolver ${resolverLabel} from ${route.client}`}
                                    onClick={() => removeRouteResolver(route.client, upstream)}
                                  >
                                    <X size={13} />
                                  </button>
                                )}
                              </li>
                            )
                          })}
                        </ul>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          className="btn-secondary justify-center px-3 py-1.5"
                          aria-label={`Remove client upstream rule ${route.client}`}
                          onClick={() => setUpstreamRoutes((current) => current.filter((item) => item.client !== route.client))}
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card mb-5">
        <div className="mb-4 flex items-baseline justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Domain routing</h2>
            <p className="mt-1 text-sm text-gray-500">Send queries for a domain and all of its subdomains to up to three routing-only resolvers, for example fritz.box to your router. Other domains keep using the default resolvers.</p>
          </div>
          <span className="text-sm tabular-nums text-gray-500">{conditionalUpstreams.length}</span>
        </div>

        <div className="grid gap-2 sm:grid-cols-[minmax(12rem,1fr)_auto]">
          <input
            className="input text-sm"
            aria-label="Domain or TLD"
            placeholder="fritz.box or lan"
            value={newConditionalDomain}
            onChange={(event) => setNewConditionalDomain(event.target.value)}
            disabled={loading}
          />
          <button
            type="button"
            className="btn-secondary whitespace-nowrap justify-center"
            onClick={addConditionalUpstream}
            disabled={loading || !newConditionalDomain.trim() || newConditionalResolvers.length === 0}
          >
            <Plus size={14} /> Add domain rule
          </button>
        </div>

        <fieldset className="mt-3" disabled={loading}>
          <legend className="mb-2 text-xs text-gray-500">Routing-only resolvers (select 1–3)</legend>
          {clientDoHResolvers.length === 0 ? (
            <p className="text-sm text-gray-500">Add a routing-only resolver in the section above first.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {clientDoHResolvers.map((resolver) => {
                const checked = newConditionalResolvers.includes(resolver.upstream)
                const limitReached = !checked && newConditionalResolvers.length >= 3
                return (
                  <label
                    key={resolver.upstream}
                    className={`inline-flex items-center gap-1.5 rounded-md border border-gray-200 px-2 py-1 text-sm dark:border-gray-700 ${limitReached ? 'opacity-50' : ''}`}
                    title={resolver.upstream}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={limitReached}
                      onChange={() => toggleConditionalResolver(resolver.upstream)}
                    />
                    <span>{resolver.alias}</span>
                  </label>
                )
              })}
            </div>
          )}
        </fieldset>

        <p className="mt-2 text-xs text-gray-500">Up to three resolvers per domain. Subdomains are matched automatically.</p>

        {conditionalUpstreams.length > 0 && (
          <ul className="mt-4 divide-y divide-gray-100 border-t border-gray-200 text-sm dark:divide-gray-700 dark:border-gray-700">
            {conditionalUpstreams.map((rule) => (
              <li key={rule.domain} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="truncate font-mono" title={rule.domain}>{rule.domain}</p>
                  <p className="truncate text-xs text-gray-500" title={rule.upstreams.join(', ')}>
                    {rule.upstreams.map((upstream) => clientDoHResolvers.find((resolver) => resolver.upstream === upstream)?.alias ?? upstream).join(', ')}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-secondary shrink-0 justify-center"
                  aria-label={`Remove domain rule ${rule.domain}`}
                  onClick={() => setConditionalUpstreams((current) => current.filter((item) => item.domain !== rule.domain))}
                >
                  <Trash2 size={14} /> Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <div className="mb-4 flex items-baseline justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Bootstrap DNS</h2>
            <p className="mt-1 text-sm text-gray-500">Used to resolve hostname-based DoH/DoT endpoints.</p>
          </div>
          <span className="text-sm tabular-nums text-gray-500">{bootstrapDns.length}/5</span>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <input
            className="input text-sm"
            aria-label="Bootstrap upstream"
            placeholder="Bootstrap upstream, e.g. https://1.1.1.1/dns-query"
            value={bootstrapUpstream}
            onChange={(event) => setBootstrapUpstream(event.target.value)}
            disabled={loading || Boolean(bootstrapResolvFile)}
          />
          <input
            className="input text-sm"
            aria-label="Bootstrap IPs"
            placeholder="Bootstrap IPs, comma-separated"
            value={bootstrapIps}
            onChange={(event) => setBootstrapIps(event.target.value)}
            disabled={loading || Boolean(bootstrapResolvFile)}
          />
          <input
            className="input text-sm"
            aria-label="Bootstrap resolvFile"
            placeholder="resolvFile path (alternative to upstream)"
            value={bootstrapResolvFile}
            onChange={(event) => setBootstrapResolvFile(event.target.value)}
            disabled={loading || Boolean(bootstrapUpstream)}
          />
          <button
            type="button"
            className="btn-secondary justify-center"
            onClick={addBootstrapDns}
            disabled={loading || bootstrapDns.length >= 5 || (!bootstrapUpstream.trim() && !bootstrapResolvFile.trim() && !bootstrapIps.trim())}
          >
            <Plus size={14} /> Add bootstrap DNS
          </button>
        </div>

        {bootstrapDns.length > 0 && (
          <ul className="mt-3 divide-y divide-gray-100 dark:divide-gray-700">
            {bootstrapDns.map((entry, index) => (
              <li key={`${entry.upstream ?? entry.resolvFile}-${index}`} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 break-all font-mono text-sm">
                  {entry.resolvFile ?? `${entry.upstream}${entry.ips?.length ? ` · ${entry.ips.join(', ')}` : ''}`}
                </span>
                <button type="button" className="btn-secondary shrink-0 justify-center" aria-label={`Remove bootstrap DNS ${index + 1}`} onClick={() => setBootstrapDns((current) => current.filter((_, itemIndex) => itemIndex !== index))}>
                  <Trash2 size={14} /> Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}