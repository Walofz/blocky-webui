import fs from 'fs'
import path from 'path'
import sqlite3 from 'sqlite3'
import { open, Database } from 'sqlite'
import type { LogEntry } from './logService'

type LogRow = {
  log_id: string
  timestamp: string
  client_ip: string
  domain: string
  upstream: string | null
  resolved_ip: string | null
  status: string
  record_type: string | null
  action: 'allow' | 'block'
  response_time: number | null
  ads_profile: string | null
}

type DashboardAggregateRow = {
  total: number
  blocked: number
  allowed: number
}

type DashboardCountRow = {
  name: string
  count: number
}

type DashboardTimelineRow = {
  bucket: number
  blocked: number
  allowed: number
}

export interface DashboardLogSummary {
  stats: {
    totalQueries: number
    blocked: number
    allowed: number
    blockRate: number
  }
  topBlockedDomains: Array<{ domain: string; count: number }>
  topClients: Array<{ ip: string; count: number }>
  timelines: {
    '1h': Array<{ time: string; blocked: number; allowed: number }>
    '24h': Array<{ time: string; blocked: number; allowed: number }>
    '7d': Array<{ time: string; blocked: number; allowed: number }>
  }
}

const LOG_RETENTION_DAYS = 7
const LOG_RETENTION_CHECK_INTERVAL_MS = 60 * 60 * 1000

let dbPromise: Promise<Database> | null = null
let pendingWrites: Promise<void> = Promise.resolve()

function getDbPath(): string {
  const configDir = process.env.CONFIG_DIR ?? path.join(process.cwd(), '..', 'config')
  return process.env.LOG_DB_PATH ?? path.join(configDir, 'logs.sqlite')
}

export async function initLogStore(): Promise<void> {
  if (dbPromise) {
    await dbPromise
    return
  }

  const dbPath = getDbPath()
  fs.mkdirSync(path.dirname(dbPath), { recursive: true })

  dbPromise = open({
    filename: dbPath,
    driver: sqlite3.Database,
  })

  const db = await dbPromise
  await db.exec(`
    CREATE TABLE IF NOT EXISTS logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      log_id TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      client_ip TEXT NOT NULL,
      domain TEXT NOT NULL,
      upstream TEXT,
      resolved_ip TEXT,
      status TEXT NOT NULL,
      record_type TEXT,
      action TEXT NOT NULL,
      response_time INTEGER,
      ads_profile TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_logs_timestamp ON logs(timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_logs_domain ON logs(domain);
    CREATE INDEX IF NOT EXISTS idx_logs_client_ip ON logs(client_ip);
    CREATE INDEX IF NOT EXISTS idx_logs_action ON logs(action);
  `)

  // Databases created before ads_profile existed: CREATE TABLE IF NOT EXISTS does not add new columns
  const columns = await db.all<{ name: string }[]>('PRAGMA table_info(logs)')
  if (!columns.some((column) => column.name === 'ads_profile')) {
    await db.exec('ALTER TABLE logs ADD COLUMN ads_profile TEXT')
  }

  await pruneExpiredLogs()
  const retentionTimer = setInterval(() => {
    void pruneExpiredLogs().catch((err) => {
      console.error('[logs] Failed to prune expired logs:', err instanceof Error ? err.message : String(err))
    })
  }, LOG_RETENTION_CHECK_INTERVAL_MS)
  retentionTimer.unref()

  console.log(`[logs] SQLite enabled at: ${dbPath}`)
}

export async function pruneExpiredLogs(): Promise<number> {
  if (!dbPromise) return 0

  await pendingWrites
  const db = await dbPromise
  const cutoff = new Date(Date.now() - LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString()
  const result = await db.run('DELETE FROM logs WHERE timestamp < ?', cutoff)
  return result.changes ?? 0
}

export async function queryDashboardLogSummary(now = new Date()): Promise<DashboardLogSummary> {
  const nowMs = now.getTime()
  const nowIso = now.toISOString()
  const dayMs = 24 * 60 * 60 * 1000
  const start24h = new Date(nowMs - dayMs).toISOString()

  if (!dbPromise) {
    return {
      stats: { totalQueries: 0, blocked: 0, allowed: 0, blockRate: 0 },
      topBlockedDomains: [],
      topClients: [],
      timelines: {
        '1h': buildEmptyTimeline(nowMs, 60 * 60 * 1000, 12),
        '24h': buildEmptyTimeline(nowMs, dayMs, 24),
        '7d': buildEmptyTimeline(nowMs, 7 * dayMs, 28),
      },
    }
  }

  await pendingWrites
  const db = await dbPromise
  const [statsRow, blockedRows, clientRows, timeline1h, timeline24h, timeline7d] = await Promise.all([
    db.get<DashboardAggregateRow>(
      `SELECT
        COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN action = 'block' THEN 1 ELSE 0 END), 0) AS blocked,
        COALESCE(SUM(CASE WHEN action = 'allow' THEN 1 ELSE 0 END), 0) AS allowed
       FROM logs WHERE timestamp >= ? AND timestamp <= ?`,
      start24h,
      nowIso
    ),
    db.all<DashboardCountRow[]>(
      `SELECT domain AS name, COUNT(*) AS count
       FROM logs WHERE timestamp >= ? AND timestamp <= ? AND action = 'block'
       GROUP BY domain ORDER BY count DESC LIMIT 10`,
      start24h,
      nowIso
    ),
    db.all<DashboardCountRow[]>(
      `SELECT client_ip AS name, COUNT(*) AS count
       FROM logs WHERE timestamp >= ? AND timestamp <= ?
       GROUP BY client_ip ORDER BY count DESC LIMIT 10`,
      start24h,
      nowIso
    ),
    queryPersistedTimeline(db, nowMs, 60 * 60 * 1000, 12),
    queryPersistedTimeline(db, nowMs, dayMs, 24),
    queryPersistedTimeline(db, nowMs, 7 * dayMs, 28),
  ])

  const totalQueries = Number(statsRow?.total ?? 0)
  const blocked = Number(statsRow?.blocked ?? 0)
  const allowed = Number(statsRow?.allowed ?? 0)

  return {
    stats: {
      totalQueries,
      blocked,
      allowed,
      blockRate: totalQueries > 0 ? Math.round((blocked / totalQueries) * 100) : 0,
    },
    topBlockedDomains: blockedRows.map((row) => ({ domain: row.name, count: Number(row.count) })),
    topClients: clientRows.map((row) => ({ ip: row.name, count: Number(row.count) })),
    timelines: { '1h': timeline1h, '24h': timeline24h, '7d': timeline7d },
  }
}

async function queryPersistedTimeline(
  db: Database,
  nowMs: number,
  windowMs: number,
  bucketCount: number
): Promise<Array<{ time: string; blocked: number; allowed: number }>> {
  const windowSeconds = Math.floor(windowMs / 1000)
  const bucketSeconds = Math.floor(windowSeconds / bucketCount)
  const endSeconds = Math.floor(nowMs / 1000)
  const startSeconds = endSeconds - windowSeconds
  const firstBucket = Math.floor(startSeconds / bucketSeconds)
  const lastBucket = Math.floor(endSeconds / bucketSeconds)
  const rows = await db.all<DashboardTimelineRow[]>(
    `SELECT
       CAST(CAST(strftime('%s', timestamp) AS INTEGER) / ? AS INTEGER) AS bucket,
       SUM(CASE WHEN action = 'block' THEN 1 ELSE 0 END) AS blocked,
       SUM(CASE WHEN action = 'allow' THEN 1 ELSE 0 END) AS allowed
     FROM logs
     WHERE timestamp >= ? AND timestamp < ?
     GROUP BY bucket`,
    bucketSeconds,
    new Date(startSeconds * 1000).toISOString(),
    new Date((endSeconds + 1) * 1000).toISOString()
  )

  const byBucket = new Map(rows.map((row) => [Number(row.bucket), row]))
  return Array.from({ length: lastBucket - firstBucket + 1 }, (_, index) => {
    const bucket = firstBucket + index
    const row = byBucket.get(bucket)
    return {
      time: new Date(bucket * bucketSeconds * 1000).toISOString(),
      blocked: Number(row?.blocked ?? 0),
      allowed: Number(row?.allowed ?? 0),
    }
  })
}

function buildEmptyTimeline(nowMs: number, windowMs: number, bucketCount: number): DashboardLogSummary['timelines']['1h'] {
  const bucketSeconds = Math.floor(windowMs / 1000 / bucketCount)
  const firstBucket = Math.floor((nowMs - windowMs) / 1000 / bucketSeconds)
  const lastBucket = Math.floor(nowMs / 1000 / bucketSeconds)
  return Array.from({ length: lastBucket - firstBucket + 1 }, (_, index) => ({
    time: new Date((firstBucket + index) * bucketSeconds * 1000).toISOString(),
    blocked: 0,
    allowed: 0,
  }))
}

export function persistLog(entry: LogEntry): void {
  if (!dbPromise) return

  pendingWrites = pendingWrites
    .then(async () => {
      const db = await dbPromise!
      await db.run(
      `
        INSERT INTO logs (
          log_id, timestamp, client_ip, domain,
          upstream, resolved_ip, status, record_type, action, response_time, ads_profile
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      entry.id,
      entry.timestamp,
      entry.clientIP,
      entry.domain,
      entry.upstream ?? null,
      entry.resolvedIP ?? null,
      entry.status,
      entry.recordType ?? null,
      entry.action,
      entry.responseTime ?? null,
      entry.adsProfile ?? null
      )
    })
    .catch((err) => {
      console.error('[logs] Failed to persist log entry:', err instanceof Error ? err.message : String(err))
    })
}

export async function queryPersistedLogs(opts: {
  limit?: number
  offset?: number
  startTime?: string
  endTime?: string
  domain?: string
  clientIP?: string
  status?: string
  recordType?: string
  action?: 'allow' | 'block'
}): Promise<LogEntry[]> {
  if (!dbPromise) return []

  await pendingWrites
  const db = await dbPromise
  const where: string[] = []
  const params: unknown[] = []

  if (opts.startTime) {
    where.push('timestamp >= ?')
    params.push(opts.startTime)
  }
  if (opts.endTime) {
    where.push('timestamp <= ?')
    params.push(opts.endTime)
  }
  if (opts.domain) {
    where.push('LOWER(domain) LIKE ?')
    params.push(`%${opts.domain.toLowerCase()}%`)
  }
  if (opts.clientIP) {
    where.push('client_ip LIKE ?')
    params.push(`%${opts.clientIP}%`)
  }
  if (opts.status) {
    where.push('status = ?')
    params.push(opts.status)
  }
  if (opts.recordType) {
    where.push('UPPER(COALESCE(record_type, \"\")) = ?')
    params.push(opts.recordType.toUpperCase())
  }
  if (opts.action) {
    where.push('action = ?')
    params.push(opts.action)
  }

  const limit = Math.max(1, Math.min(opts.limit ?? 200, 5000))
  const offset = Math.max(0, Math.trunc(opts.offset ?? 0))
  const sql = `
    SELECT log_id, timestamp, client_ip, domain, upstream, resolved_ip, status, record_type, action, response_time, ads_profile
    FROM logs
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY id DESC
    LIMIT ?
    OFFSET ?
  `

  const rows = await db.all<LogRow[]>(sql, ...params, limit, offset)
  return rows.map((row) => ({
    id: row.log_id,
    timestamp: row.timestamp,
    clientIP: row.client_ip,
    domain: row.domain,
    upstream: row.upstream ?? undefined,
    resolvedIP: row.resolved_ip ?? undefined,
    status: row.status,
    recordType: row.record_type ?? undefined,
    action: row.action,
    responseTime: row.response_time ?? undefined,
    adsProfile: row.ads_profile ?? undefined,
  }))
}

export async function clearPersistedLogs(): Promise<number> {
  if (!dbPromise) return 0
  await pendingWrites
  const db = await dbPromise
  const result = await db.run('DELETE FROM logs')
  return result.changes ?? 0
}
