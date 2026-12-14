import { describe, expect, it } from 'vitest'
import { buildUpstreamUsage } from '../pages/Reports'
import type { LogEntry } from '../api/client'

let sequence = 0

function entry(upstream?: string): LogEntry {
  sequence += 1
  return {
    id: `log-${sequence}`,
    timestamp: new Date().toISOString(),
    clientIP: '192.168.1.10',
    domain: 'example.com',
    upstream,
    status: 'RESOLVED',
    action: 'allow',
  }
}

describe('buildUpstreamUsage', () => {
  it('counts queries per upstream with aliases and percentages', () => {
    const usage = buildUpstreamUsage(
      [entry('1.1.1.1'), entry('1.1.1.1'), entry('8.8.8.8'), entry(undefined)],
      { '1.1.1.1': 'Cloudflare' },
    )

    expect(usage.total).toBe(3)
    expect(usage.rows).toEqual([
      { upstream: '1.1.1.1', label: 'Cloudflare', count: 2, percent: (2 / 3) * 100 },
      { upstream: '8.8.8.8', label: '8.8.8.8', count: 1, percent: (1 / 3) * 100 },
    ])
  })

  it('returns an empty result when no query reached an upstream', () => {
    expect(buildUpstreamUsage([entry(undefined)])).toEqual({ total: 0, rows: [] })
  })

  it('resolves a DoT alias when the log omits the default port', () => {
    const usage = buildUpstreamUsage(
      [entry('tcp-tls:dns.google'), entry('tcp-tls:dns.google')],
      { 'tcp-tls:dns.google:853': 'ggDNS (DoT)' },
    )

    expect(usage.rows).toEqual([
      { upstream: 'tcp-tls:dns.google', label: 'ggDNS (DoT)', count: 2, percent: 100 },
    ])
  })
})
