import React, { useEffect, useState } from 'react'
import { Activity, Plus, Save, Trash2 } from 'lucide-react'
import { BootstrapDnsEntry, logsApi, UpstreamAliases, UpstreamHealth } from '../api/client'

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

function getErrorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'response' in error) {
    const response = (error as { response?: { data?: { error?: string; details?: string[] } } }).response
    return response?.data?.details?.join(', ') ?? response?.data?.error ?? 'Unable to save upstream settings'
  }
  return 'Unable to save upstream settings'
}

export default function UpstreamSettings() {
  const [upstreams, setUpstreams] = useState<string[]>([])
  const [aliases, setAliases] = useState<UpstreamAliases>({})
  const [bootstrapDns, setBootstrapDns] = useState<BootstrapDnsEntry[]>([])
  const [newUpstream, setNewUpstream] = useState('')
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
    setAliases((current) => {
      const next = { ...current }
      delete next[upstream]
      return next
    })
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
      const saved = await logsApi.saveUpstreams(upstreams, cleanAliases, bootstrapDns)
      setUpstreams(saved.upstreams)
      setAliases(saved.upstreamAliases)
      setBootstrapDns(saved.bootstrapDns)
      setNotice('Upstream settings saved and applied')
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