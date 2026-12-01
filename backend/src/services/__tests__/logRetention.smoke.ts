import assert from 'assert'
import { appendLog } from '../logService'
import { initLogStore, pruneExpiredLogs, queryPersistedLogs } from '../logStore'

async function main() {
  process.env.LOG_DB_PATH = ':memory:'
  await initLogStore()

  const now = Date.now()
  const log = (domain: string, timestamp: string) => appendLog({
    timestamp,
    clientIP: '192.168.1.10',
    domain,
    status: 'RESOLVED',
    action: 'allow',
  })

  log('expired.example', new Date(now - 8 * 24 * 60 * 60 * 1000).toISOString())
  log('recent.example', new Date(now - 60 * 1000).toISOString())
  await new Promise((resolve) => setTimeout(resolve, 0))

  const removed = await pruneExpiredLogs()
  const remaining = await queryPersistedLogs({ limit: 200 })

  assert.strictEqual(removed, 1)
  assert.deepStrictEqual(remaining.map((entry) => entry.domain), ['recent.example'])
  console.log('logRetention smoke test: ALL PASSED')
  process.exit(0)
}

main().catch((err) => {
  console.error('logRetention smoke test FAILED:', err)
  process.exit(1)
})
