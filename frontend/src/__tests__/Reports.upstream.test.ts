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

  it('counts CONDITIONAL queries using the matching domain rule and alias', () => {
    const conditionalLog: LogEntry = {
      ...entry(undefined),
      domain: 'www.googleapis.com',
      status: 'CONDITIONAL',
    }
    const usage = buildUpstreamUsage(
      [conditionalLog, entry('1.1.1.1')],
      { 'tcp-tls:dns.google:853': 'googleDNS' },
      [{ domain: 'googleapis.com', upstreams: ['tcp-tls:dns.google:853'] }],
    )

    expect(usage.total).toBe(2)
    expect(usage.rows).toEqual([
      { upstream: 'tcp-tls:dns.google:853', label: 'googleDNS', count: 1, percent: 50 },
      { upstream: '1.1.1.1', label: '1.1.1.1', count: 1, percent: 50 },
    ])
  })

  it('counts a multi-upstream conditional rule once with joined labels', () => {
    const conditionalLog: LogEntry = {
      ...entry(undefined),
      domain: 'nas.fritz.box',
      status: 'CONDITIONAL',
    }
    const usage = buildUpstreamUsage(
      [conditionalLog],
      { '10.0.0.1': 'Router', '1.1.1.1': 'Cloudflare' },
      [{ domain: 'fritz.box', upstreams: ['10.0.0.1', '1.1.1.1'] }],
    )

    expect(usage.total).toBe(1)
    expect(usage.rows).toEqual([
      { upstream: '10.0.0.1, 1.1.1.1', label: 'Router, Cloudflare', count: 1, percent: 100 },
    ])
  })

  it('ignores CONDITIONAL queries without a matching rule', () => {
    const conditionalLog: LogEntry = {
      ...entry(undefined),
      domain: 'unknown.example',
      status: 'CONDITIONAL',
    }

    expect(buildUpstreamUsage([conditionalLog], {}, [])).toEqual({ total: 0, rows: [] })
  })
})
