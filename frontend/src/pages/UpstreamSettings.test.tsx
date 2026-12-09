import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import UpstreamSettings from './UpstreamSettings'
import { logsApi } from '../api/client'

vi.mock('../api/client', () => ({
  logsApi: {
    getUpstreamConfig: vi.fn(),
    saveUpstreams: vi.fn(),
    checkUpstreamHealth: vi.fn(),
  },
}))

beforeEach(() => {
  vi.mocked(logsApi.getUpstreamConfig).mockResolvedValue({
    upstreams: ['https://cloudflare-dns.com/dns-query'],
    upstreamAliases: { 'https://cloudflare-dns.com/dns-query': 'Cloudflare' },
    bootstrapDns: [],
  })
  vi.mocked(logsApi.saveUpstreams).mockImplementation(async (upstreams, upstreamAliases, bootstrapDns) => ({
    upstreams,
    upstreamAliases,
    bootstrapDns,
  }))
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('Upstream DNS settings', () => {
  it('offers DoH and DoT presets from global anycast providers', async () => {
    render(<UpstreamSettings />)

    await screen.findByRole('textbox', { name: 'Alias for https://cloudflare-dns.com/dns-query' })
    expect(screen.getByRole('button', { name: 'dns.google (DoT)' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'dns.quad9.net (DoH)' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'dns.adguard-dns.com (DoT)' })).toBeEnabled()
  })

  it('lets users edit a resolver alias and save bootstrap DNS separately from logs', async () => {
    render(<UpstreamSettings />)

    const aliasInput = await screen.findByRole('textbox', { name: 'Alias for https://cloudflare-dns.com/dns-query' })
    expect(aliasInput).toHaveValue('Cloudflare')
    fireEvent.change(aliasInput, { target: { value: 'Home DoH' } })

    fireEvent.change(screen.getByRole('textbox', { name: 'Bootstrap IPs' }), {
      target: { value: '1.1.1.1, 8.8.8.8' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add bootstrap DNS' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))

    await waitFor(() => {
      expect(logsApi.saveUpstreams).toHaveBeenCalledWith(
        ['https://cloudflare-dns.com/dns-query'],
        { 'https://cloudflare-dns.com/dns-query': 'Home DoH' },
        [{ upstream: '1.1.1.1' }, { upstream: '8.8.8.8' }],
      )
    })
    expect(await screen.findByRole('status')).toHaveTextContent('Upstream settings saved and applied')
  })

  it('adds a DoT resolver with a configurable alias', async () => {
    render(<UpstreamSettings />)

    await screen.findByRole('textbox', { name: 'Alias for https://cloudflare-dns.com/dns-query' })
    const endpointInput = screen.getByRole('textbox', { name: 'Custom upstream endpoint' })
    fireEvent.change(endpointInput, {
      target: { value: 'tcp-tls:dns.google:853' },
    })
    expect(endpointInput).toHaveValue('tcp-tls:dns.google:853')
    const addButton = screen.getByRole('button', { name: 'Add resolver' })
    expect(addButton).toBeEnabled()
    fireEvent.click(addButton)

    const aliasInput = await screen.findByRole('textbox', { name: 'Alias for tcp-tls:dns.google:853' })
    expect(aliasInput).toHaveValue('dns.google (DoT)')
    fireEvent.change(aliasInput, { target: { value: 'Google Secure DNS' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))

    await waitFor(() => {
      expect(logsApi.saveUpstreams).toHaveBeenCalledWith(
        ['https://cloudflare-dns.com/dns-query', 'tcp-tls:dns.google:853'],
        {
          'https://cloudflare-dns.com/dns-query': 'Cloudflare',
          'tcp-tls:dns.google:853': 'Google Secure DNS',
        },
        [],
      )
    })
  })
})
