import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Logs from './Logs'
import { logsApi } from '../api/client'

vi.mock('../hooks/useLogStream', () => ({
  useLogStream: () => ({ logs: [], connected: true, clear: vi.fn() }),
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
  vi.mocked(logsApi.getUpstreamConfig).mockResolvedValue({ upstreams: [], bootstrapDns: [] })
  vi.mocked(logsApi.saveUpstreams).mockResolvedValue({ upstreams: [], bootstrapDns: [] })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('Logs history pagination', () => {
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

describe('Upstream configuration', () => {
  it('adds plain bootstrap DNS IPs entered without an upstream', async () => {
    render(<Logs />)

    fireEvent.change(screen.getByPlaceholderText('Bootstrap IPs, comma-separated (for hostname DoH/DoT)'), {
      target: { value: '1.1.1.1, 8.8.8.8' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add bootstrap DNS' }))

    expect(screen.getAllByText('1.1.1.1')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Remove bootstrap DNS 1' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove bootstrap DNS 2' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save Upstreams' }))

    await waitFor(() => {
      expect(logsApi.saveUpstreams).toHaveBeenCalledWith([], [
        { upstream: '1.1.1.1' },
        { upstream: '8.8.8.8' },
      ])
    })
  })

  it('saves DoH upstreams and bootstrap DNS settings together', async () => {
    render(<Logs />)

    const dohPreset = screen.getByRole('button', { name: 'cloudflare-dns.com (DoH)' })
    expect(dohPreset).toHaveAttribute('title', 'https://cloudflare-dns.com/dns-query')
    fireEvent.click(dohPreset)
    fireEvent.change(screen.getByPlaceholderText('Bootstrap upstream, e.g. https://1.1.1.1/dns-query'), {
      target: { value: 'tcp-tls:dns.google:853' },
    })
    fireEvent.change(screen.getByPlaceholderText('Bootstrap IPs, comma-separated (for hostname DoH/DoT)'), {
      target: { value: '8.8.8.8, 8.8.4.4' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add bootstrap DNS' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save Upstreams' }))

    await waitFor(() => {
      expect(logsApi.saveUpstreams).toHaveBeenCalledWith(
        ['https://cloudflare-dns.com/dns-query'],
        [{ upstream: 'tcp-tls:dns.google:853', ips: ['8.8.8.8', '8.8.4.4'] }],
      )
    })
  })
})
