import React, { useEffect, useState } from 'react'
import { Wifi, WifiOff, Eraser, ShieldCheck, ShieldOff } from 'lucide-react'
import clsx from 'clsx'
import { useLogStream } from '../hooks/useLogStream'
import { adsProfilesApi, dnsApi, logsApi, AdsProfile, ConditionalUpstream, LogEntry, UpstreamAliases } from '../api/client'
import { findConditionalRule, resolveUpstreamAlias } from '../utils/upstreamAlias'

interface Filters {
  domain: string
  clientIP: string
  status: string
  recordType: string
}

export function formatUpstreamLabel(upstream: string, aliases: UpstreamAliases): string {
  const matchedAlias = resolveUpstreamAlias(upstream, aliases)
  if (matchedAlias) return matchedAlias

  const dot = /^tcp-tls:(\[[^\]]+\]|[^:]+)(?::(\d+))?$/i.exec(upstream)

  if (/^https:\/\//i.test(upstream)) {
    try {
      return `${new URL(upstream).hostname} (DoH)`
    } catch {
      return upstream
    }
  }

  if (dot) return `${dot[1].replace(/^\[|\]$/g, '')} (DoT)`
  return upstream
}

// Blocky logs conditional answers only as "CONDITIONAL", so their resolver comes from the matching domain rule.
// Blocked queries have no upstream; the Upstream column shows the Ads Profile that blocked them instead.
function upstreamDisplay(log: LogEntry, aliases: UpstreamAliases, rules: ConditionalUpstream[]): { label: string | null; title?: string; blocked?: boolean } {
  if (log.upstream) return { label: formatUpstreamLabel(log.upstream, aliases), title: log.upstream }
  if (log.status === 'BLOCKED' && log.adsProfile) {
    // Stored value can carry extra detail after the profile name ("ads-basic: metrics.example.com");
    // show only the name and keep the full value in the tooltip.
    const name = log.adsProfile.split(':')[0].trim() || log.adsProfile
    return { label: name, title: `Blocked by Ads Profile: ${log.adsProfile}`, blocked: true }
  }
  if (log.status === 'CONDITIONAL') {
    const rule = findConditionalRule(log.domain, rules)
    if (rule) {
      return {
        label: rule.upstreams.map((upstream) => formatUpstreamLabel(upstream, aliases)).join(', '),
        title: `Conditional rule ${rule.domain}: ${rule.upstreams.join(', ')}`,
      }
    }
  }
  return { label: null }
}

export default function Logs() {
  const [filters, setFilters] = useState<Filters>({ domain: '', clientIP: '', status: '', recordType: '' })
  const [liveMode, setLiveMode] = useState(true)
  const [staticLogs, setStaticLogs] = useState<LogEntry[]>([])
  const [staticHasNext, setStaticHasNext] = useState(false)
  const [historyPage, setHistoryPage] = useState(0)
  const [loadingStatic, setLoadingStatic] = useState(false)
  const [upstreamAliases, setUpstreamAliases] = useState<UpstreamAliases>({})
  const [conditionalRules, setConditionalRules] = useState<ConditionalUpstream[]>([])
  const [clearingLogs, setClearingLogs] = useState(false)
  const [profiles, setProfiles] = useState<AdsProfile[]>([])
  const [allowlistProfile, setAllowlistProfile] = useState('')
  const [allowingDomain, setAllowingDomain] = useState<string | null>(null)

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
      setUpstreamAliases({
        ...config.upstreamAliases,
        ...Object.fromEntries(config.clientDoHResolvers.map(({ upstream, alias }) => [upstream, alias])),
      })
      setConditionalRules(config.conditionalUpstreams ?? [])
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
      <div
        data-testid="log-table-scroll"
        className="h-[832px] max-h-[calc(100vh-16rem)] shrink-0 overflow-auto rounded-lg border border-gray-200 bg-white"
      >
        {loadingStatic ? (
          <div className="p-6 text-gray-400 text-center">Loading…</div>
        ) : displayLogs.length === 0 ? (
          <div className="p-6 text-gray-400 text-center">
            {liveMode ? 'Waiting for log events…' : 'No logs found'}
          </div>
        ) : (
          <table className="w-full min-w-[1264px] table-fixed text-xs">
            <colgroup>
              <col className="w-28" />
              <col className="w-32" />
              <col className="w-80" />
              <col className="w-32" />
              <col className="w-56" />
              <col className="w-28" />
              <col className="w-20" />
              <col className="w-16" />
              <col className="w-24" />
            </colgroup>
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
              {displayLogs.map((log) => {
                const upstream = upstreamDisplay(log, upstreamAliases, conditionalRules)
                return (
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
                  <td className="overflow-hidden bg-sky-50/30 px-3 py-1.5 font-mono font-semibold text-gray-900 dark:bg-sky-950/10 dark:text-gray-100">
                    <span className="block truncate" title={log.domain}>{log.domain}</span>
                  </td>
                  <td className="px-3 py-1.5 font-mono text-gray-500" title={upstream.title}>
                    <span className={clsx('block max-w-32 truncate', upstream.blocked && 'text-red-700 dark:text-red-300')}>
                      {upstream.label ?? '—'}
                    </span>
                  </td>
                  <td className="overflow-hidden bg-sky-50/30 px-3 py-1.5 font-mono font-medium text-gray-700 dark:bg-sky-950/10 dark:text-gray-200">
                    <span className="block truncate" title={log.resolvedIP}>{log.resolvedIP ?? '—'}</span>
                  </td>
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
                )
              })}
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
