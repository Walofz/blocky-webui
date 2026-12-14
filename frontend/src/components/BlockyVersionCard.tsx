import React, { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Download, ExternalLink, RefreshCw, Tag } from 'lucide-react'
import { blockyVersionApi, BlockyVersionInfo } from '../api/client'

const SOURCE_LABELS: Record<NonNullable<BlockyVersionInfo['currentVersionSource']>, string> = {
  env: 'BLOCKY_VERSION override',
  blocky: 'Blocky HTTP page',
  docker: 'Docker image label',
}

function getErrorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'response' in error) {
    const response = (error as { response?: { data?: { message?: string; error?: string } } }).response
    return response?.data?.message ?? response?.data?.error ?? 'Blocky update failed'
  }
  return 'Blocky update failed'
}

function VersionRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-gray-100 pb-2 last:border-0 last:pb-0 dark:border-gray-700">
      <span className="text-gray-500 dark:text-gray-300">{label}</span>
      <span className="text-right font-medium">{value}</span>
    </div>
  )
}

export default function BlockyVersionCard() {
  const [info, setInfo] = useState<BlockyVersionInfo | null>(null)
  const [loading, setLoading] = useState(true)
  const [updating, setUpdating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [updateError, setUpdateError] = useState<string | null>(null)
  const [updateNotice, setUpdateNotice] = useState<string | null>(null)

  const load = useCallback(async (refresh = false) => {
    try {
      setLoading(true)
      setInfo(await blockyVersionApi.get(refresh))
      setError(null)
    } catch {
      setError('Failed to check the Blocky version')
    } finally {
      setLoading(false)
    }
  }, [])

  const update = async () => {
    try {
      setUpdating(true)
      setUpdateError(null)
      setUpdateNotice(null)
      const result = await blockyVersionApi.update()
      setUpdateNotice(result.message)
    } catch (err) {
      setUpdateError(getErrorMessage(err))
    } finally {
      await load(true)
      setUpdating(false)
    }
  }

  useEffect(() => {
    void load()
  }, [load])

  return (
    <div className="card space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Tag size={18} className="text-slate-500" /> Blocky DNS Version
          </h2>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            Compare the running Blocky DNS with the latest release on GitHub.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={loading}
          className="btn-secondary justify-center text-xs sm:w-auto"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          Check now
        </button>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-red-600">{error}</p>
      ) : !info ? (
        <p className="text-sm text-gray-500">Checking version…</p>
      ) : (
        <>
          <div className="space-y-2 text-sm">
            <VersionRow
              label="Current version"
              value={info.currentVersion ?? <span className="text-gray-400">Unknown</span>}
            />
            {info.currentVersion && info.currentVersionSource && (
              <p className="text-xs text-gray-400 dark:text-gray-500">
                Detected from {SOURCE_LABELS[info.currentVersionSource]}
              </p>
            )}
            <VersionRow
              label="Latest release"
              value={info.latestVersion ? (
                info.releaseUrl ? (
                  <a
                    href={info.releaseUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-primary-600 hover:underline dark:text-blue-400"
                  >
                    {info.latestVersion}
                    <ExternalLink size={12} />
                  </a>
                ) : info.latestVersion
              ) : <span className="text-gray-400">Unavailable</span>}
            />
            {info.publishedAt && (
              <VersionRow
                label="Released"
                value={new Date(info.publishedAt).toLocaleDateString()}
              />
            )}
            <VersionRow
              label="Status"
              value={
                info.updateAvailable === true ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                    <AlertTriangle size={12} /> Update available
                  </span>
                ) : info.updateAvailable === false ? (
                  <span className="badge-green">
                    <CheckCircle2 size={12} className="mr-1 shrink-0" /> Up to date
                  </span>
                ) : (
                  <span className="badge-gray">Unknown</span>
                )
              }
            />
          </div>

          {info.updateAvailable === true && (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="font-medium">
                  Blocky {info.latestVersion} is available
                  {info.currentVersion ? ` (running ${info.currentVersion})` : ''}.
                </p>
                <button
                  type="button"
                  onClick={() => void update()}
                  disabled={updating || loading}
                  className="btn btn-primary justify-center whitespace-nowrap"
                >
                  <Download size={14} />
                  {updating ? 'Updating…' : 'Update now'}
                </button>
              </div>
              <p className="mt-2 text-xs">
                Pulls the latest image and recreates the Blocky container. If the new container fails to start, the previous container is restored.
                You can also run manually:
              </p>
              <code className="mt-1 block overflow-x-auto rounded bg-white/70 px-2 py-1 font-mono text-xs dark:bg-gray-900/60">
                {info.updateCommand}
              </code>
            </div>
          )}

          {updateNotice && (
            <p role="status" className="text-sm text-green-700 dark:text-green-300">{updateNotice}</p>
          )}
          {updateError && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">{updateError}</p>
          )}

          {info.currentVersionError && !info.currentVersion && (
            <p className="text-xs text-amber-700 dark:text-amber-300">{info.currentVersionError}</p>
          )}
          {info.latestReleaseError && (
            <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
              {info.latestReleaseError}
            </p>
          )}
          <p className="text-xs text-gray-400 dark:text-gray-500">
            Last checked {new Date(info.checkedAt).toLocaleString()}
          </p>
        </>
      )}
    </div>
  )
}
