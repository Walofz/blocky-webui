import React, { useEffect, useState } from 'react'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts'
import { RefreshCw, ShieldOff, ShieldCheck, Activity, Database } from 'lucide-react'
import { dashboardApi, DashboardData } from '../api/client'
import BlockyVersionCard from '../components/BlockyVersionCard'
import clsx from 'clsx'

type TimeRange = '24h' | '7d'

function StatCard({ label, value, sub, color }: {
  label: string; value: string | number; sub?: string; color?: string
}) {
  return (
    <div className="card flex flex-col gap-1">
      <span className="text-xs font-medium text-gray-500 uppercase tracking-wide">{label}</span>
      <span className={clsx('text-3xl font-bold', color ?? 'text-gray-900')}>{value}</span>
      {sub && <span className="text-xs text-gray-400">{sub}</span>}
    </div>
  )
}

export default function Dashboard() {
  const [data, setData] = useState<DashboardData | null>(null)
  const [loading, setLoading] = useState(true)
  const [range, setRange] = useState<TimeRange>('24h')
  const [error, setError] = useState<string | null>(null)
  const [isDarkMode, setIsDarkMode] = useState(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  )
  const countFormatter = new Intl.NumberFormat()
  const percentFormatter = new Intl.NumberFormat(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  })

  const formatCount = (value: number) => countFormatter.format(value)
  const formatPercent = (value: number) => `${percentFormatter.format(value)}%`

  const load = async () => {
    try {
      setLoading(true)
      setData(await dashboardApi.get())
      setError(null)
    } catch (e) {
      setError('Failed to load dashboard data')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    const t = setInterval(load, 15000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    const root = document.documentElement
    const observer = new MutationObserver(() => {
      setIsDarkMode(root.classList.contains('dark'))
    })
    observer.observe(root, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])

  if (loading && !data) return (
    <div className="p-8 text-gray-500">Loading dashboard…</div>
  )

  if (error) return (
    <div className="p-8 text-red-600">{error}</div>
  )

  const d = data!
  const timelineData = d.timelines[range]
  const chartGridColor = isDarkMode ? '#334155' : '#e8ecef'
  const chartTickColor = isDarkMode ? '#cbd5e1' : '#334155'
  const tooltipBackground = isDarkMode ? '#0f172a' : '#ffffff'
  const tooltipText = isDarkMode ? '#e2e8f0' : '#0f172a'

  const formatTime = (iso: string) => {
    const dt = new Date(iso)
    if (range === '7d') return dt.toLocaleDateString('en', { weekday: 'short', month: 'short', day: 'numeric' })
    return dt.toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  }

  return (
    <div className="p-4 sm:p-6 space-y-6 w-full">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-bold text-gray-900">Dashboard</h1>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <span className={clsx(
            'flex items-center gap-1 text-sm font-medium',
            d.system.up ? 'text-green-600' : 'text-red-600'
          )}>
            <Activity size={16} />
            {d.system.up ? 'Blocky Online' : 'Blocky Offline'}
          </span>
          <button onClick={load} className="btn-secondary w-full sm:w-auto justify-center" disabled={loading}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard label="Total Queries" value={formatCount(d.stats.totalQueries)} sub="last 24h" />
        <StatCard
          label="Blocked"
          value={formatCount(d.stats.blocked)}
          color="text-red-600"
          sub="queries blocked in last 24h"
        />
        <StatCard
          label="Allowed"
          value={formatCount(d.stats.allowed)}
          color="text-green-600"
          sub="queries allowed in last 24h"
        />
        <StatCard
          label="Block Rate"
          value={formatPercent(d.stats.blockRate)}
          color={d.stats.blockRate > 50 ? 'text-orange-600' : 'text-blue-600'}
          sub="last 24h"
        />
      </div>

      {/* Timeline */}
      <div className="card overflow-hidden">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Query Timeline</h2>
          <div className="inline-flex w-fit rounded-md bg-gray-100 p-1 dark:bg-gray-800" role="group" aria-label="Timeline range">
            {(['24h', '7d'] as TimeRange[]).map((r) => (
              <button
                key={r}
                onClick={() => setRange(r)}
                aria-pressed={range === r}
                className={clsx(
                  'min-w-[3rem] rounded px-3 py-1.5 text-sm font-medium transition-colors',
                  range === r
                    ? 'bg-white text-gray-900 shadow-sm dark:bg-gray-700 dark:text-white'
                    : 'text-gray-500 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white'
                )}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
        <ResponsiveContainer width="100%" height={280}>
          <BarChart data={timelineData} barCategoryGap={range === '24h' ? '10%' : '20%'} barGap={3} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid strokeDasharray="2 4" stroke={chartGridColor} />
            <XAxis
              dataKey="time"
              tickFormatter={formatTime}
              interval={range === '24h' ? 2 : 3}
              minTickGap={16}
              tickLine={false}
              tick={{ fontSize: '0.6875rem', fill: chartTickColor }}
            />
            <YAxis tickFormatter={(value) => countFormatter.format(Number(value))} tick={{ fontSize: '0.6875rem', fill: chartTickColor }} />
            <Tooltip
              cursor={false}
              labelFormatter={(l) => formatTime(String(l))}
              formatter={(value: number, name: string) => [formatCount(value), name]}
              contentStyle={{
                backgroundColor: tooltipBackground,
                borderColor: chartGridColor,
                color: tooltipText,
                borderRadius: 6,
                boxShadow: isDarkMode ? '0 8px 24px rgba(0, 0, 0, 0.3)' : '0 8px 24px rgba(15, 23, 42, 0.12)',
              }}
              labelStyle={{ color: tooltipText }}
              itemStyle={{ color: tooltipText }}
            />
            <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: '0.75rem', paddingTop: 6 }} />
            <Bar dataKey="allowed" name="Allowed queries" fill="#2f9e66" maxBarSize={28} radius={[4, 4, 0, 0]} />
            <Bar dataKey="blocked" name="Blocked queries" fill="#d94f4f" maxBarSize={28} radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Top domains + clients */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="card">
          <h2 className="text-lg font-semibold mb-3 flex items-center gap-2">
            <ShieldOff size={18} className="text-red-500" /> Top Blocked Domains
          </h2>
          {d.topBlockedDomains.length === 0 ? (
            <p className="text-sm text-gray-400">No data yet</p>
          ) : (
            <table className="w-full text-sm">
              <tbody>
                {d.topBlockedDomains.map(({ domain, count }) => (
                  <tr key={domain} className="border-b border-gray-100 dark:border-gray-700 last:border-0">
                    <td className="py-1.5 text-gray-700 dark:text-gray-200 font-mono text-xs">{domain}</td>
                    <td className="py-1.5 text-right font-semibold text-red-600">{formatCount(count)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="card">
          <h2 className="text-lg font-semibold mb-3 flex items-center gap-2">
            <Database size={18} className="text-blue-500" /> Top Clients
          </h2>
          {d.topClients.length === 0 ? (
            <p className="text-sm text-gray-400">No data yet</p>
          ) : (
            <table className="w-full text-sm">
              <tbody>
                {d.topClients.map(({ ip, name, count }) => (
                  <tr key={ip} className="border-b border-gray-100 dark:border-gray-700 last:border-0">
                    <td className="py-1.5 text-xs text-gray-700 dark:text-gray-200" title={name ? ip : undefined}>
                      {name ? `${name} (${ip})` : <span className="font-mono text-gray-500">{ip}</span>}
                    </td>
                    <td className="py-1.5 text-right font-semibold text-blue-600">{formatCount(count)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Groups health + system status */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="card">
          <h2 className="text-lg font-semibold mb-3 flex items-center gap-2">
            <ShieldCheck size={18} className="text-green-500" /> Groups Health
          </h2>
          {d.groupsHealth.length === 0 ? (
            <p className="text-sm text-gray-400">No groups configured</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-gray-400 dark:text-gray-500 border-b border-gray-100 dark:border-gray-700">
                  <th className="text-left pb-1">Group</th>
                  <th className="text-left pb-1">Profile</th>
                  <th className="text-right pb-1">Clients</th>
                </tr>
              </thead>
              <tbody>
                {d.groupsHealth.map((g) => (
                  <tr key={g.name} className="border-b border-gray-100 dark:border-gray-700 last:border-0">
                    <td className="py-1.5 font-medium text-gray-900 dark:text-gray-100">{g.name}</td>
                    <td className="py-1.5 text-gray-500 dark:text-gray-300">{g.adsProfile}</td>
                    <td className="py-1.5 text-right text-gray-500 dark:text-gray-300">{formatCount(g.clientCount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="card space-y-3">
          <h2 className="text-lg font-semibold">System Status</h2>
          <div className="space-y-2 text-sm">
            <Row label="Blocky Status" value={
              <span className={d.system.up ? 'badge-green' : 'badge-red'}>
                {d.system.up ? 'Online' : 'Offline'}
              </span>
            } />
            <Row label="Last Reload" value={d.system.lastReloadAt
              ? new Date(d.system.lastReloadAt).toLocaleString()
              : 'Never'} />
            <Row label="Reload Status" value={
              <span className={d.system.lastReloadStatus === 'ok' ? 'badge-green' : d.system.lastReloadStatus === 'error' ? 'badge-red' : 'badge-gray'}>
                {d.system.lastReloadStatus}
              </span>
            } />
            <Row label="Config Version" value={`v${d.system.configVersion}`} />
            <Row label="Ads Profiles" value={formatCount(d.configSummary.adsProfileCount)} />
            <Row label="Groups" value={formatCount(d.configSummary.groupCount)} />
            <Row label="DNS Records" value={formatCount(d.configSummary.dnsRecordCount)} />
          </div>
        </div>
      </div>

      <BlockyVersionCard />
    </div>
  )
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between border-b border-gray-100 dark:border-gray-700 pb-2 last:border-0 last:pb-0">
      <span className="text-gray-500 dark:text-gray-300">{label}</span>
      <span className="font-medium">{value}</span>
    </div>
  )
}
