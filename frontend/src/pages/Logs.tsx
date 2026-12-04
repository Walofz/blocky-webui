import React, { useEffect, useState } from 'react'
import { Wifi, WifiOff, Eraser, ShieldCheck, ShieldOff } from 'lucide-react'
import clsx from 'clsx'
import { useLogStream } from '../hooks/useLogStream'
import { adsProfilesApi, dnsApi, logsApi, AdsProfile, BootstrapDnsEntry, LogEntry, UpstreamHealth } from '../api/client'

interface Filters {
  domain: string
  clientIP: string
  status: string
  recordType: string
}

function formatUpstreamLabel(upstream: string): string {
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

export default function Logs() {
  const [filters, setFilters] = useState<Filters>({ domain: '', clientIP: '', status: '', recordType: '' })
  const [liveMode, setLiveMode] = useState(true)
  const [staticLogs, setStaticLogs] = useState<LogEntry[]>([])
  const [staticHasNext, setStaticHasNext] = useState(false)
  const [historyPage, setHistoryPage] = useState(0)
  const [loadingStatic, setLoadingStatic] = useState(false)
  const [upstreams, setUpstreams] = useState<string[]>([])
  const [customUpstream, setCustomUpstream] = useState('')
  const [bootstrapDns, setBootstrapDns] = useState<BootstrapDnsEntry[]>([])
  const [bootstrapUpstream, setBootstrapUpstream] = useState('')
  const [bootstrapIps, setBootstrapIps] = useState('')
  const [bootstrapResolvFile, setBootstrapResolvFile] = useState('')
  const [savingUpstreams, setSavingUpstreams] = useState(false)
  const [upstreamHealth, setUpstreamHealth] = useState<UpstreamHealth[]>([])
  const [checkingUpstreams, setCheckingUpstreams] = useState(false)
  const [clearingLogs, setClearingLogs] = useState(false)
  const [profiles, setProfiles] = useState<AdsProfile[]>([])
  const [allowlistProfile, setAllowlistProfile] = useState('')
  const [allowingDomain, setAllowingDomain] = useState<string | null>(null)

  const UPSTREAM_PRESETS = [
    '1.1.1.1',
    '8.8.8.8',
    '9.9.9.9',
    '208.67.222.222',
    '94.140.14.14',
    'https://cloudflare-dns.com/dns-query',
    'tcp-tls:1.1.1.1:853',
  ]

  const { logs: streamLogs, connected, clear } = useLogStream(
    liveMode ? filters : { domain: '', clientIP: '', status: '', recordType: '' }
  )

  const loadStatic = async (page = historyPage) => {
    try {
      setLoadingStatic(true)
      const results = await logsApi.list({
        domain: filters.domain || undefined,
        clientIP: filters.clientIP || undefined,
        status: filters.status || undefined,
        recordType: filters.recordType || undefined,
        limit: 201,
        offset: page * 200,
      })
      setStaticLogs(results.slice(0, 200))
      setStaticHasNext(results.length > 200)
    } finally {
      setLoadingStatic(false)
    }
  }

  useEffect(() => {
    if (!liveMode) loadStatic(historyPage)
  }, [liveMode, filters, historyPage])

  useEffect(() => {
    logsApi.getUpstreamConfig().then((config) => {
      setUpstreams(config.upstreams)
      setBootstrapDns(config.bootstrapDns)
    }).catch(() => undefined)
  }, [])

  useEffect(() => {
    adsProfilesApi.list().then((items) => {
      setProfiles(items)
      setAllowlistProfile(items.find((item) => item.allowlists.length > 0)?.name ?? items[0]?.name ?? '')
    }).catch(() => undefined)
  }, [])

  const displayLogs = liveMode ? streamLogs : staticLogs

  const setFilter = (key: keyof Filters, val: string) => {
    setHistoryPage(0)
    setFilters((f) => ({ ...f, [key]: val }))
  }

  const togglePreset = (ip: string) => {
    setUpstreams((prev) => {
      if (prev.includes(ip)) return prev.filter((v) => v !== ip)
      if (prev.length >= 5) return prev
      return [...prev, ip]
    })
  }

  const addCustomUpstream = () => {
    const next = customUpstream.trim()
    if (!next) return
    setUpstreams((prev) => {
      if (prev.includes(next) || prev.length >= 5) return prev
      return [...prev, next]
    })
    setCustomUpstream('')
  }

  const addBootstrapDns = () => {
    const upstream = bootstrapUpstream.trim()
    const resolvFile = bootstrapResolvFile.trim()
    const ips = bootstrapIps.split(',').map((ip) => ip.trim()).filter(Boolean)
    if ((upstream && resolvFile) || bootstrapDns.length >= 5) return

    if (!upstream && !resolvFile && ips.length > 0) {
      const availableSlots = 5 - bootstrapDns.length
      setBootstrapDns((prev) => [...prev, ...ips.slice(0, availableSlots).map((ip) => ({ upstream: ip }))])
      setBootstrapIps(ips.length > availableSlots ? ips.slice(availableSlots).join(', ') : '')
      return
    }
    if (!upstream && !resolvFile) return

    const entry: BootstrapDnsEntry = resolvFile
      ? { resolvFile }
      : {
          upstream,
          ...(ips.length > 0 ? { ips } : {}),
        }
    setBootstrapDns((prev) => [...prev, entry])
    setBootstrapUpstream('')
    setBootstrapIps('')
    setBootstrapResolvFile('')
  }

  const saveUpstreams = async () => {
    try {
      setSavingUpstreams(true)
      const saved = await logsApi.saveUpstreams(upstreams, bootstrapDns)
      setUpstreams(saved.upstreams)
      setBootstrapDns(saved.bootstrapDns)
      alert('Saved upstreams')
    } catch {
      alert('Save upstreams failed')
    } finally {
      setSavingUpstreams(false)
    }
  }

  const checkUpstreamHealth = async () => {
    try {
      setCheckingUpstreams(true)
      setUpstreamHealth(await logsApi.checkUpstreamHealth())
    } catch {
      alert('Upstream health check failed')
    } finally {
      setCheckingUpstreams(false)
    }
  }

  const clearBackendLogs = async (clearFiles: boolean) => {
    try {
      setClearingLogs(true)
      await logsApi.clear(clearFiles)
      clear()
      if (!liveMode) {
        setHistoryPage(0)
        await loadStatic(0)
      }
      alert(clearFiles ? 'Cleared memory + log files' : 'Cleared memory logs')
    } catch {
      alert('Clear logs failed')
    } finally {
      setClearingLogs(false)
    }
  }

  const quickAllowlist = async (domain: string) => {
    if (!allowlistProfile) {
      alert('Create an Ads Profile first, then choose it for the allowlist.')
      return
    }
    try {
      setAllowingDomain(domain)
      const result = await dnsApi.quickAllowlist(domain, allowlistProfile)
      alert(result.alreadyAllowed
        ? `${domain} is already allowlisted in ${allowlistProfile}`
        : `${domain} added to ${allowlistProfile}`)
    } catch (error) {
      const message = error && typeof error === 'object' && 'response' in error
        ? (error as { response?: { data?: { error?: string } } }).response?.data?.error
        : undefined
      alert(message ?? 'Quick allowlist failed')
    } finally {
      setAllowingDomain(null)
    }
  }

  return (
    <div className="p-4 sm:p-6 flex flex-col min-h-[calc(100vh-4rem)] w-full">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between mb-4">
        <div>
          <h1 className="text-2xl font-bold">Realtime Logs</h1>
          <p className="text-sm text-gray-500 mt-1">Live DNS query stream with filters</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {liveMode && (
            <span className={clsx(
              'flex items-center gap-1 text-sm font-medium',
              connected ? 'text-green-600' : 'text-gray-400'
            )}>
              {connected ? <Wifi size={16} /> : <WifiOff size={16} />}
              {connected ? 'Connected' : 'Connecting…'}
            </span>
          )}
          <button
            className={clsx(
              'btn w-full sm:w-auto justify-center',
              liveMode ? 'btn-primary' : 'btn-secondary'
            )}
            onClick={() => setLiveMode(true)}
          >
            Live
          </button>
          <button
            className={clsx(
              'btn w-full sm:w-auto justify-center',
              !liveMode ? 'btn-primary' : 'btn-secondary'
            )}
            onClick={() => setLiveMode(false)}
          >
            History
          </button>
          {liveMode && (
            <button className="btn-secondary w-full sm:w-auto justify-center" onClick={clear}>
              <Eraser size={14} /> Clear
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="mb-4 rounded-lg border border-gray-200 bg-white p-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-2">
          <h2 className="text-sm font-semibold text-gray-700">Upstreams ({upstreams.length}/5)</h2>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button className="btn-secondary w-full justify-center sm:w-auto" onClick={checkUpstreamHealth} disabled={checkingUpstreams || upstreams.length === 0}>
              {checkingUpstreams ? 'Checking…' : 'Check health'}
            </button>
            <button className="btn btn-primary w-full sm:w-auto justify-center" onClick={saveUpstreams} disabled={savingUpstreams || upstreams.length > 5}>
              {savingUpstreams ? 'Saving…' : 'Save Upstreams'}
            </button>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 mb-3">
          {UPSTREAM_PRESETS.map((ip) => (
            <button
              key={ip}
              className={clsx('btn btn-secondary text-xs', upstreams.includes(ip) && 'ring-2 ring-primary-500')}
              onClick={() => togglePreset(ip)}
              type="button"
              title={ip}
            >
              {formatUpstreamLabel(ip)}
            </button>
          ))}
        </div>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <input
            className="input text-sm"
            placeholder="Custom upstream e.g. tcp+udp:1.1.1.1"
            value={customUpstream}
            onChange={(e) => setCustomUpstream(e.target.value)}
          />
          <button className="btn btn-secondary w-full sm:w-auto justify-center" type="button" onClick={addCustomUpstream} disabled={upstreams.length >= 5}>
            Add
          </button>
        </div>
        {upstreams.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-2">
            {upstreams.map((item) => (
              <button key={item} className="badge-blue" title={item} onClick={() => setUpstreams((prev) => prev.filter((v) => v !== item))}>
                {formatUpstreamLabel(item)} ×
              </button>
            ))}
          </div>
        )}
        <div className="mt-4 border-t border-gray-200 pt-3">
          <h3 className="text-sm font-semibold text-gray-700">Bootstrap DNS ({bootstrapDns.length}/5)</h3>
          <p className="mt-1 text-xs text-gray-500">Used to resolve hostname-based DoH/DoT upstreams.</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <input
              className="input text-sm"
              placeholder="Bootstrap upstream, e.g. https://1.1.1.1/dns-query"
              value={bootstrapUpstream}
              onChange={(event) => setBootstrapUpstream(event.target.value)}
              disabled={Boolean(bootstrapResolvFile)}
            />
            <input
              className="input text-sm"
              placeholder="Bootstrap IPs, comma-separated (for hostname DoH/DoT)"
              value={bootstrapIps}
              onChange={(event) => setBootstrapIps(event.target.value)}
              disabled={Boolean(bootstrapResolvFile)}
            />
            <input
              className="input text-sm"
              placeholder="resolvFile path (alternative to upstream)"
              value={bootstrapResolvFile}
              onChange={(event) => setBootstrapResolvFile(event.target.value)}
              disabled={Boolean(bootstrapUpstream)}
            />
            <button
              className="btn btn-secondary w-full justify-center sm:w-auto"
              type="button"
              onClick={addBootstrapDns}
              disabled={bootstrapDns.length >= 5 || (!bootstrapUpstream.trim() && !bootstrapResolvFile.trim() && !bootstrapIps.trim())}
            >
              Add bootstrap DNS
            </button>
          </div>
          {bootstrapDns.length > 0 && (
            <ul className="mt-2 divide-y divide-gray-100 text-sm dark:divide-gray-700">
              {bootstrapDns.map((entry, index) => (
                <li key={`${entry.upstream ?? entry.resolvFile}-${index}`} className="flex items-center justify-between gap-2 py-2">
                  <span className="min-w-0 break-all font-mono">
                    {entry.resolvFile ?? `${entry.upstream}${entry.ips?.length ? ` · ${entry.ips.join(', ')}` : ''}`}
                  </span>
                  <button
                    className="btn-secondary shrink-0"
                    type="button"
                    aria-label={`Remove bootstrap DNS ${index + 1}`}
                    onClick={() => setBootstrapDns((prev) => prev.filter((_, itemIndex) => itemIndex !== index))}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {upstreamHealth.length > 0 && (
          <ul className="mt-3 divide-y divide-gray-100 text-sm dark:divide-gray-700">
            {upstreamHealth.map((result) => (
              <li key={result.upstream} className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="font-mono" title={result.upstream}>{formatUpstreamLabel(result.upstream)}</span>
                <span className={result.ok ? 'text-green-600' : 'text-red-600'}>
                  {result.ok ? `Healthy · ${result.latencyMs} ms` : `Unreachable · ${result.detail}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2 mb-3">
        <label htmlFor="allowlist-profile" className="text-sm text-gray-600">Quick allowlist profile</label>
        <select
          id="allowlist-profile"
          className="input text-sm sm:max-w-xs"
          value={allowlistProfile}
          onChange={(event) => setAllowlistProfile(event.target.value)}
          disabled={profiles.length === 0}
        >
          {profiles.length === 0 ? <option value="">No Ads Profiles</option> : profiles.map((profile) => (
            <option key={profile.name} value={profile.name}>{profile.name}</option>
          ))}
        </select>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <input
          className="input text-sm"
          placeholder="Filter domain…"
          value={filters.domain}
          onChange={(e) => setFilter('domain', e.target.value)}
        />
        <input
          className="input text-sm"
          placeholder="Filter client IP…"
          value={filters.clientIP}
          onChange={(e) => setFilter('clientIP', e.target.value)}
        />
        <input
          className="input text-sm"
          placeholder="Type (A, AAAA, CNAME...)"
          value={filters.recordType}
          onChange={(e) => setFilter('recordType', e.target.value.toUpperCase())}
        />
        <select
          className="input text-sm"
          value={filters.status}
          onChange={(e) => setFilter('status', e.target.value)}
        >
          <option value="">All statuses</option>
          <option value="BLOCKED">BLOCKED</option>
          <option value="RESOLVED">RESOLVED</option>
          <option value="CACHED">CACHED</option>
        </select>
      </div>

      {/* Log table */}
      <div className="flex-1 overflow-auto rounded-lg border border-gray-200 bg-white">
        {loadingStatic ? (
          <div className="p-6 text-gray-400 text-center">Loading…</div>
        ) : displayLogs.length === 0 ? (
          <div className="p-6 text-gray-400 text-center">
            {liveMode ? 'Waiting for log events…' : 'No logs found'}
          </div>
        ) : (
          <table className="w-full text-xs min-w-[1000px]">
            <thead className="bg-gray-50 border-b border-gray-200 sticky top-0">
              <tr>
                <th className="text-left px-3 py-2 font-semibold text-gray-500">Time</th>
                <th className="text-left px-3 py-2 font-semibold text-gray-500">Client</th>
                <th className="text-left px-3 py-2 font-semibold text-gray-500">Domain</th>
                <th className="text-left px-3 py-2 font-semibold text-gray-500">Upstream</th>
                <th className="text-left px-3 py-2 font-semibold text-gray-500">Resolved IP</th>
                <th className="text-left px-3 py-2 font-semibold text-gray-500">Status</th>
                <th className="text-left px-3 py-2 font-semibold text-gray-500">Type</th>
                <th className="text-left px-3 py-2 font-semibold text-gray-500">ms</th>
                <th className="text-right px-3 py-2 font-semibold text-gray-500">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {displayLogs.map((log) => (
                <tr
                  key={log.id}
                  className={clsx(
                    'hover:bg-gray-50',
                    log.status === 'BLOCKED' ? 'bg-red-50/30' : ''
                  )}
                >
                  <td className="px-3 py-1.5 text-gray-400 whitespace-nowrap">
                    {new Date(log.timestamp).toLocaleTimeString()}
                  </td>
                  <td className="px-3 py-1.5" title={log.clientName ? log.clientIP : undefined}>
                    {log.clientName ?? <span className="font-mono">{log.clientIP}</span>}
                  </td>
                  <td className="px-3 py-1.5 font-mono">{log.domain}</td>
                  <td className="px-3 py-1.5 font-mono text-gray-500" title={log.upstream}>
                    <span className="block max-w-32 truncate">{log.upstream ? formatUpstreamLabel(log.upstream) : '—'}</span>
                  </td>
                  <td className="px-3 py-1.5 font-mono text-gray-500">{log.resolvedIP ?? '—'}</td>
                  <td className="px-3 py-1.5">
                    {log.status === 'BLOCKED' ? (
                      <span className="badge-red flex items-center gap-1">
                        <ShieldOff size={10} /> BLOCKED
                      </span>
                    ) : log.status === 'RESOLVED' ? (
                      <span className="badge-green flex items-center gap-1">
                        <ShieldCheck size={10} /> RESOLVED
                      </span>
                    ) : (
                      <span className="badge-blue flex items-center gap-1">
                        <ShieldCheck size={10} /> {log.status || 'UNKNOWN'}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-1.5 text-gray-500">{log.recordType ?? '—'}</td>
                  <td className="px-3 py-1.5 text-gray-400">
                    {log.responseTime != null ? log.responseTime : '—'}
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    {log.status === 'BLOCKED' && (
                      <button
                        type="button"
                        className="btn-secondary px-2 py-1 text-xs"
                        onClick={() => quickAllowlist(log.domain)}
                        disabled={!allowlistProfile || allowingDomain === log.domain}
                        title={`Add ${log.domain} to ${allowlistProfile || 'an Ads Profile'} allowlist`}
                      >
                        <ShieldCheck size={13} /> {allowingDomain === log.domain ? 'Saving…' : 'Allow'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {!liveMode && (
        <div className="flex items-center justify-between mt-2">
          <p className="text-xs text-gray-400">
            Showing {staticLogs.length} events · Page {historyPage + 1}
          </p>
          <div className="flex gap-2">
            <button
              className="btn-secondary"
              onClick={() => setHistoryPage((page) => Math.max(0, page - 1))}
              disabled={historyPage === 0 || loadingStatic}
            >
              Previous
            </button>
            <button
              className="btn-secondary"
              onClick={() => setHistoryPage((page) => page + 1)}
              disabled={!staticHasNext || loadingStatic}
            >
              Next
            </button>
          </div>
        </div>
      )}

      {liveMode && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between mt-2 gap-2">
          <p className="text-xs text-gray-400">
            Showing latest {displayLogs.length} events · SSE stream
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full sm:w-auto">
            <button className="btn-secondary w-full justify-center" onClick={() => clearBackendLogs(false)} disabled={clearingLogs}>
              Clear Memory Logs
            </button>
            <button className="btn-secondary w-full justify-center" onClick={() => clearBackendLogs(true)} disabled={clearingLogs}>
              Clear Log Files
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
