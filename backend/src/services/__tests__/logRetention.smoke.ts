import assert from 'assert'
import { appendLog } from '../logService'
import { initLogStore, pruneExpiredLogs, queryDashboardLogSummary, queryPersistedLogs } from '../logStore'

async function main() {
  process.env.LOG_DB_PATH = ':memory:'
  await initLogStore()

  const now = Date.now()
  const log = (domain: string, timestamp: string, action: 'allow' | 'block' = 'allow') => appendLog({
    timestamp,
    clientIP: '192.168.1.10',
    domain,
    status: action === 'block' ? 'BLOCKED' : 'RESOLVED',
    action,
  })

  log('expired.example', new Date(now - 8 * 24 * 60 * 60 * 1000).toISOString())
  log('recent.example', new Date(now - 60 * 1000).toISOString())
  await new Promise((resolve) => setTimeout(resolve, 0))

  const removed = await pruneExpiredLogs()
  const remaining = await queryPersistedLogs({ limit: 200 })

  assert.strictEqual(removed, 1)
  assert.deepStrictEqual(remaining.map((entry) => entry.domain), ['recent.example'])

  log('previous-day.example', new Date(now - 25 * 60 * 60 * 1000).toISOString(), 'block')
  for (let index = 0; index < 1001; index++) {
    log(
      'load.example',
      new Date(now - index).toISOString(),
      index % 2 === 0 ? 'block' : 'allow'
    )
  }
  const last24Hours = await queryPersistedLogs({
    limit: 2000,
    startTime: new Date(now - 24 * 60 * 60 * 1000).toISOString(),
    endTime: new Date(now).toISOString(),
  })
  assert.strictEqual(last24Hours.length, 1002)
  assert(!last24Hours.some((entry) => entry.domain === 'previous-day.example'))

  const secondPage = await queryPersistedLogs({
    limit: 200,
    offset: 1000,
    startTime: new Date(now - 24 * 60 * 60 * 1000).toISOString(),
    endTime: new Date(now).toISOString(),
  })
  assert.strictEqual(secondPage.length, 2)

  const dashboard = await queryDashboardLogSummary(new Date(now))
  assert.strictEqual(dashboard.stats.totalQueries, 1002)
  assert.strictEqual(dashboard.stats.blocked, 501)
  assert.strictEqual(dashboard.stats.allowed, 501)
  assert.deepStrictEqual(dashboard.topBlockedDomains, [{ domain: 'load.example', count: 501 }])
  assert(dashboard.timelines['24h'].every((bucket) => new Date(bucket.time).getMinutes() === 0), '24h buckets should align to the hour')
  assert(dashboard.timelines['24h'].every((bucket) => new Date(bucket.time).getSeconds() === 0), '24h buckets should start at second zero')
  assert.strictEqual(
    dashboard.timelines['1h'].reduce((sum, bucket) => sum + bucket.blocked + bucket.allowed, 0),
    1002
  )

  console.log('logRetention smoke test: ALL PASSED')
  process.exit(0)
}

main().catch((err) => {
  console.error('logRetention smoke test FAILED:', err)
  process.exit(1)
})
