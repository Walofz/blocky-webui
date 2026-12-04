import React, { useEffect, useState } from 'react'
import { CalendarClock, RefreshCw, Save } from 'lucide-react'
import { ListCountsResponse, ListStatisticsSettings, ListUpdateSchedule, ListUpdateStatus, listUpdatesApi } from '../api/client'

const DEFAULT_SCHEDULE: ListUpdateSchedule = { enabled: false, cronExpression: '0 3 * * *' }

function getErrorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'response' in error) {
    const response = (error as { response?: { data?: { message?: string; error?: string } } }).response
    return response?.data?.message ?? response?.data?.error ?? 'List update request failed'
  }
  return 'List update request failed'
}

function formatTime(value: string | null): string {
  return value ? new Date(value).toLocaleString() : 'Not run yet'
}

export default function ListUpdates() {
  const [schedule, setSchedule] = useState(DEFAULT_SCHEDULE)
  const [status, setStatus] = useState<ListUpdateStatus | null>(null)
  const [listCounts, setListCounts] = useState<ListCountsResponse | null>(null)
  const [statisticsSettings, setStatisticsSettings] = useState<ListStatisticsSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingCounts, setLoadingCounts] = useState(true)
  const [loadingStatistics, setLoadingStatistics] = useState(true)
  const [savingStatistics, setSavingStatistics] = useState(false)
  const [saving, setSaving] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const loadStatus = async () => {
    try {
      const current = await listUpdatesApi.getStatus()
      setStatus(current)
      setSchedule(current.schedule)
      setError(null)
    } catch (loadError) {
      setError(getErrorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }

  const loadCounts = async () => {
    try {
      setLoadingCounts(true)
      setListCounts(await listUpdatesApi.getCounts())
    } catch (countsError) {
      setListCounts({
        available: false,
        message: getErrorMessage(countsError),
        lists: { denylist: {}, allowlist: {} },
      })
    } finally {
      setLoadingCounts(false)
    }
  }

  const loadStatisticsSettings = async () => {
    try {
      setStatisticsSettings(await listUpdatesApi.getStatisticsSettings())
    } catch (settingsError) {
      setError(getErrorMessage(settingsError))
    } finally {
      setLoadingStatistics(false)
    }
  }

  useEffect(() => {
    void loadStatus()
    void loadCounts()
    void loadStatisticsSettings()
  }, [])

  const updateStatisticsSetting = async (enabled: boolean) => {
    try {
      setSavingStatistics(true)
      setError(null)
      setNotice(null)
      const saved = await listUpdatesApi.setStatisticsEnabled(enabled)
      setStatisticsSettings(saved)
      if (saved.reload?.ok) {
        setNotice(saved.reload.message)
        if (enabled) void loadCounts()
      } else {
        setError(saved.reload?.message ?? 'Statistics setting was saved, but Blocky did not reload')
      }
    } catch (settingsError) {
      setError(getErrorMessage(settingsError))
      void loadStatisticsSettings()
    } finally {
      setSavingStatistics(false)
    }
  }

  const save = async () => {
    try {
      setSaving(true)
      setError(null)
      setNotice(null)
      const saved = await listUpdatesApi.saveSchedule(schedule)
      setStatus(saved)
      setSchedule(saved.schedule)
      setNotice('List update schedule saved')
    } catch (saveError) {
      setError(getErrorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  const refreshNow = async () => {
    try {
      setRefreshing(true)
      setError(null)
      setNotice(null)
      const result = await listUpdatesApi.refreshNow()
      setStatus(result)
      setNotice(result.message)
      await loadCounts()
    } catch (refreshError) {
      setError(getErrorMessage(refreshError))
      void loadStatus()
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-4xl p-4 sm:p-6">
      <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">List Updates</h1>
          <p className="mt-1 text-sm text-gray-500">Refresh Blocky blocklists now or on a cron schedule</p>
        </div>
        <button type="button" className="btn btn-primary justify-center" onClick={refreshNow} disabled={loading || refreshing || Boolean(status?.running)}>
          <RefreshCw size={15} className={refreshing || status?.running ? 'animate-spin' : undefined} />
          {refreshing || status?.running ? 'Refreshing…' : 'Update now'}
        </button>
      </header>

      {error && <div role="alert" className="mb-4 rounded-md bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>}
      {notice && <div role="status" className="mb-4 rounded-md bg-green-50 px-4 py-2 text-sm text-green-700">{notice}</div>}

      <section className="card mb-5">
        <div className="mb-4 flex items-center gap-3">
          <CalendarClock size={20} className="text-primary-600" />
          <div>
            <h2 className="text-lg font-semibold">Automatic schedule</h2>
            <p className="text-sm text-gray-500">Runs in the backend server's local timezone.</p>
          </div>
        </div>

        <label className="mb-4 flex items-center gap-3 text-sm font-medium">
          <input
            type="checkbox"
            checked={schedule.enabled}
            onChange={(event) => setSchedule((current) => ({ ...current, enabled: event.target.checked }))}
            disabled={loading}
            className="h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500"
          />
          Enable scheduled list updates
        </label>

        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <div>
            <label htmlFor="list-update-cron" className="label">Cron expression</label>
            <input
              id="list-update-cron"
              className="input font-mono text-sm"
              value={schedule.cronExpression}
              onChange={(event) => setSchedule((current) => ({ ...current, cronExpression: event.target.value }))}
              placeholder="0 3 * * *"
              disabled={loading}
              spellCheck={false}
            />
            <p className="mt-1 text-xs text-gray-500">Five fields: minute hour day-of-month month day-of-week. Example: <code>0 */6 * * *</code> runs every six hours.</p>
          </div>
          <button type="button" className="btn-secondary justify-center" onClick={save} disabled={loading || saving}>
            <Save size={14} /> {saving ? 'Saving…' : 'Save schedule'}
          </button>
        </div>
      </section>

      <section className="card mb-5">
        <h2 className="text-lg font-semibold">Blocky statistics</h2>
        <p className="mt-1 text-sm text-gray-500">Required for per-list entry counts. This also exposes aggregate DNS query and client statistics through Blocky's HTTP API.</p>
        <label className="mt-4 flex items-center gap-3 text-sm font-medium">
          <input
            type="checkbox"
            aria-label="Enable Blocky statistics"
            checked={statisticsSettings?.enabled ?? false}
            onChange={(event) => void updateStatisticsSetting(event.target.checked)}
            disabled={loadingStatistics || savingStatistics}
            className="h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500"
          />
          {savingStatistics ? 'Applying…' : statisticsSettings?.enabled ? 'Enabled' : 'Disabled'}
        </label>
        <p className="mt-2 text-xs text-gray-500">
          {loadingStatistics ? 'Loading setting…' : statisticsSettings?.managed ? 'Managed by this WebUI.' : 'Currently inherited from config/config.yaml.'}
        </p>
      </section>

      <section className="card mb-5">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold">Entries per list</h2>
            <p className="mt-1 text-sm text-gray-500">Current parsed entry counts reported by Blocky for each profile.</p>
          </div>
          <button type="button" className="btn-secondary justify-center" onClick={loadCounts} disabled={loadingCounts}>
            <RefreshCw size={14} className={loadingCounts ? 'animate-spin' : undefined} />
            {loadingCounts ? 'Loading…' : 'Refresh counts'}
          </button>
        </div>

        {loadingCounts ? (
          <p className="py-3 text-sm text-gray-500">Loading list counts…</p>
        ) : !listCounts?.available ? (
          <p role="status" className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
            {listCounts?.message ?? 'List counts are unavailable.'}
          </p>
        ) : (() => {
          const groups = Array.from(new Set([
            ...Object.keys(listCounts.lists.denylist),
            ...Object.keys(listCounts.lists.allowlist),
          ])).sort()

          if (groups.length === 0) return <p className="py-3 text-sm text-gray-500">No blocklist or allowlist entries are loaded.</p>

          return (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[32rem] text-sm">
                <thead>
                  <tr className="border-b border-gray-200 text-left text-xs uppercase text-gray-500">
                    <th className="px-3 py-2 font-semibold">Profile</th>
                    <th className="px-3 py-2 text-right font-semibold">Blocklist entries</th>
                    <th className="px-3 py-2 text-right font-semibold">Allowlist entries</th>
                    <th className="px-3 py-2 text-right font-semibold">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                  {groups.map((group) => {
                    const denyCount = listCounts.lists.denylist[group] ?? 0
                    const allowCount = listCounts.lists.allowlist[group] ?? 0
                    return (
                      <tr key={group}>
                        <th scope="row" className="px-3 py-2 text-left font-medium">{group}</th>
                        <td className="px-3 py-2 text-right tabular-nums">{denyCount.toLocaleString()}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{allowCount.toLocaleString()}</td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums">{(denyCount + allowCount).toLocaleString()}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )
        })()}
      </section>

      <section className="card">
        <h2 className="mb-3 text-lg font-semibold">Refresh status</h2>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-gray-500">Schedule</dt>
            <dd className="mt-1 font-medium">{loading ? 'Loading…' : schedule.enabled ? 'Enabled' : 'Disabled'}</dd>
          </div>
          <div>
            <dt className="text-gray-500">Next run</dt>
            <dd className="mt-1 font-medium">{status?.schedule.enabled ? formatTime(status.nextRunAt) : 'Not scheduled'}</dd>
          </div>
          <div>
            <dt className="text-gray-500">Last run</dt>
            <dd className="mt-1 font-medium">{formatTime(status?.lastRunAt ?? null)}</dd>
          </div>
          <div>
            <dt className="text-gray-500">Last result</dt>
            <dd className={status?.lastResult ? status.lastResult.ok ? 'mt-1 font-medium text-green-700' : 'mt-1 font-medium text-red-700' : 'mt-1 font-medium'}>
              {status?.lastResult?.message ?? 'No refresh run in this backend session'}
            </dd>
          </div>
        </dl>
      </section>
    </div>
  )
}