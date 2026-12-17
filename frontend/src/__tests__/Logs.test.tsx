import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Logs, { formatUpstreamLabel } from '../pages/Logs'
import { logsApi } from '../api/client'

vi.mock('../hooks/useLogStream', () => ({
  useLogStream: () => ({
    logs: [{
      id: 'live-upstream',
      timestamp: new Date().toISOString(),
      clientIP: '192.168.1.10',
      domain: 'very-long-subdomain-name-that-should-not-resize-the-table.example.com',
      upstream: 'https://d.adguard-dns.com/dns-query',
      status: 'RESOLVED',
      action: 'allow' as const,
    }],
    connected: true,
    clear: vi.fn(),
  }),
}))

vi.mock('../api/client', () => ({
  adsProfilesApi: {
    list: vi.fn().mockResolvedValue([]),
  },
  dnsApi: {
    quickAllowlist: vi.fn(),
  },
  logsApi: {
    list: vi.fn(),
    getUpstreamConfig: vi.fn(),
    clear: vi.fn(),
    saveUpstreams: vi.fn(),
  },
}))

function createLogs(start: number, count: number) {
  return Array.from({ length: count }, (_, index) => ({
    id: String(start + index),
    timestamp: new Date().toISOString(),
    clientIP: '192.168.1.10',
    domain: `domain-${start + index}.test`,
    status: 'RESOLVED',
    recordType: 'A',
    action: 'allow' as const,
  }))
}

beforeEach(() => {
  vi.spyOn(window, 'alert').mockImplementation(() => undefined)
  vi.mocked(logsApi.list).mockImplementation(async (params) => {
    const offset = params?.offset ?? 0
    return createLogs(offset, offset === 0 ? 201 : 1)
  })
  vi.mocked(logsApi.getUpstreamConfig).mockResolvedValue({
    upstreams: ['https://cloudflare-dns.com/dns-query'],
    clientDoHResolvers: [{ upstream: 'https://d.adguard-dns.com/dns-query', alias: 'AdGuard Family' }],
    upstreamRoutes: [],
    upstreamAliases: { 'https://cloudflare-dns.com/dns-query': 'Family DNS' },
    bootstrapDns: [],
  })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('Logs history pagination', () => {
  it('uses the configured DoT alias when the log omits the default port', () => {
    expect(formatUpstreamLabel('tcp-tls:one.one.one.one', {
      'tcp-tls:one.one.one.one:853': 'CF (DoT)',
    })).toBe('CF (DoT)')
  })

  it('keeps the log table fixed and truncates long domain values', async () => {
    render(<Logs />)

    const domain = await screen.findByText('very-long-subdomain-name-that-should-not-resize-the-table.example.com')

    expect(domain).toHaveClass('truncate')
    expect(domain).toHaveAttribute('title', 'very-long-subdomain-name-that-should-not-resize-the-table.example.com')
    expect(domain.closest('table')).toHaveClass('table-fixed', 'min-w-[1264px]')
    expect(screen.getByTestId('log-table-scroll')).toHaveClass('h-[832px]', 'overflow-auto')
  })

  it('shows the resolver of the matching domain rule for a CONDITIONAL answer', async () => {
    vi.mocked(logsApi.getUpstreamConfig).mockResolvedValueOnce({
      upstreams: ['https://cloudflare-dns.com/dns-query'],
      clientDoHResolvers: [{ upstream: 'tcp-tls:dns.google:853', alias: 'googleDNS' }],
      upstreamRoutes: [],
      conditionalUpstreams: [{ domain: 'googleapis.com', upstreams: ['tcp-tls:dns.google:853'] }],
      upstreamAliases: {},
      bootstrapDns: [],
    })
    vi.mocked(logsApi.list).mockResolvedValue([{
      id: 'conditional-1',
      timestamp: new Date().toISOString(),
      clientIP: '192.168.1.10',
      domain: 'www.googleapis.com',
      status: 'CONDITIONAL',
      recordType: 'A',
      action: 'allow' as const,
    }])
    render(<Logs />)
    fireEvent.click(screen.getByRole('button', { name: 'History' }))

    const alias = await screen.findByText('googleDNS')
    expect(alias.closest('td')).toHaveAttribute('title', 'Conditional rule googleapis.com: tcp-tls:dns.google:853')
  })

  it('shows the routing-only DoH alias instead of a long upstream URL', async () => {
    render(<Logs />)

    const alias = await screen.findByText('AdGuard Family')
    expect(alias.closest('td')).toHaveAttribute('title', 'https://d.adguard-dns.com/dns-query')
  })

  it('shows which Ads Profile blocked a query', async () => {
    vi.mocked(logsApi.list).mockResolvedValue([{
      id: 'blocked-1',
      timestamp: new Date().toISOString(),
      clientIP: '192.168.1.10',
      domain: 'ads.example.test',
      status: 'BLOCKED',
      recordType: 'A',
      action: 'block' as const,
      adsProfile: 'ads-strict',
    }])
    render(<Logs />)
    fireEvent.click(screen.getByRole('button', { name: 'History' }))

    const profile = await screen.findByText('ads-strict')
    const cells = profile.closest('tr')!.querySelectorAll('td')
    // Column 3 (0-based) is Upstream; the Ads Profile must not appear under the BLOCKED badge in Status.
    expect(cells[3]).toContainElement(profile)
    expect(cells[3]).toHaveAttribute('title', 'Blocked by Ads Profile: ads-strict')
    expect(cells[5]).not.toContainElement(profile)
  })

  it('shows only the Ads Profile name in Upstream and keeps the full detail in the tooltip', async () => {
    vi.mocked(logsApi.list).mockResolvedValue([{
      id: 'blocked-detail-1',
      timestamp: new Date().toISOString(),
      clientIP: '192.168.1.10',
      domain: 'metrics.example.test',
      status: 'BLOCKED',
      recordType: 'A',
      action: 'block' as const,
      adsProfile: 'ads-basic: metrics.example.test',
    }])
    render(<Logs />)
    fireEvent.click(screen.getByRole('button', { name: 'History' }))

    const name = await screen.findByText('ads-basic')
    const cell = name.closest('td')!
    expect(cell).toHaveAttribute('title', 'Blocked by Ads Profile: ads-basic: metrics.example.test')
    expect(screen.queryByText('ads-basic: metrics.example.test')).not.toBeInTheDocument()
  })

  it('shows 200 rows per page and navigates to the next page', async () => {
    render(<Logs />)
    fireEvent.click(screen.getByRole('button', { name: 'History' }))

    await waitFor(() => {
      expect(logsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 201, offset: 0 }))
    })
    expect(screen.getByText('domain-0.test')).toBeInTheDocument()
    expect(screen.getByText('domain-199.test')).toBeInTheDocument()
    expect(screen.queryByText('domain-200.test')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => {
      expect(logsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 201, offset: 200 }))
    })
    expect(screen.getByText('domain-200.test')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Previous' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
  })
})
