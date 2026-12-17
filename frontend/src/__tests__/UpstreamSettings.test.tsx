import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import UpstreamSettings from '../pages/UpstreamSettings'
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
    clientDoHResolvers: [],
    upstreamRoutes: [],
    upstreamAliases: { 'https://cloudflare-dns.com/dns-query': 'Cloudflare' },
    bootstrapDns: [],
  })
  vi.mocked(logsApi.saveUpstreams).mockImplementation(async (upstreams, upstreamAliases, bootstrapDns, upstreamRoutes, clientDoHResolvers, upstreamStrategy) => ({
    upstreams,
    upstreamStrategy,
    clientDoHResolvers,
    upstreamRoutes,
    upstreamAliases,
    bootstrapDns,
    reload: { ok: true, message: 'Blocky restarted with new config' },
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
        [],
        [],
        undefined,
        [],
      )
    })
    expect(await screen.findByRole('status')).toHaveTextContent('Blocky restarted with new config')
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
        [],
        [],
        undefined,
        [],
      )
    })
  })

  it('routes a client subnet through a selected upstream and saves the rule', async () => {
    render(<UpstreamSettings />)

    await screen.findByRole('textbox', { name: 'Alias for https://cloudflare-dns.com/dns-query' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Client IP or subnet' }), {
      target: { value: '192.168.0.0/24' },
    })
    fireEvent.change(screen.getByRole('combobox', { name: 'Client upstream' }), {
      target: { value: 'https://cloudflare-dns.com/dns-query' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add routing rule' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))

    expect(screen.getByRole('columnheader', { name: 'Client' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Type' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Resolver' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'Subnet' })).toBeInTheDocument()

    await waitFor(() => {
      expect(logsApi.saveUpstreams).toHaveBeenCalledWith(
        ['https://cloudflare-dns.com/dns-query'],
        { 'https://cloudflare-dns.com/dns-query': 'Cloudflare' },
        [],
        [{ client: '192.168.0.0/24', upstreams: ['https://cloudflare-dns.com/dns-query'] }],
        [],
        undefined,
        [],
      )
    })
  })

  it('expands an IPv4 range shorthand into multiple client routing rules', async () => {
    render(<UpstreamSettings />)

    await screen.findByRole('textbox', { name: 'Alias for https://cloudflare-dns.com/dns-query' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Client IP or subnet' }), {
      target: { value: '192.168.10.1-3' },
    })
    fireEvent.change(screen.getByRole('combobox', { name: 'Client upstream' }), {
      target: { value: 'https://cloudflare-dns.com/dns-query' },
    })

    expect(screen.getByText(/Expands to 3 client rules: 192\.168\.10\.1, 192\.168\.10\.2, 192\.168\.10\.3/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Add routing rule' }))
    expect(screen.getByText('192.168.10.1')).toBeInTheDocument()
    expect(screen.getByText('192.168.10.2')).toBeInTheDocument()
    expect(screen.getByText('192.168.10.3')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))

    await waitFor(() => {
      expect(logsApi.saveUpstreams).toHaveBeenCalledWith(
        ['https://cloudflare-dns.com/dns-query'],
        { 'https://cloudflare-dns.com/dns-query': 'Cloudflare' },
        [],
        [
          { client: '192.168.10.1', upstreams: ['https://cloudflare-dns.com/dns-query'] },
          { client: '192.168.10.2', upstreams: ['https://cloudflare-dns.com/dns-query'] },
          { client: '192.168.10.3', upstreams: ['https://cloudflare-dns.com/dns-query'] },
        ],
        [],
        undefined,
        [],
      )
    })
  })

  it('adds comma-separated clients as separate client routing rules', async () => {
    render(<UpstreamSettings />)

    await screen.findByRole('textbox', { name: 'Alias for https://cloudflare-dns.com/dns-query' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Client IP or subnet' }), {
      target: { value: '192.168.10.10, 192.168.10.19, 192.168.10.30' },
    })
    fireEvent.change(screen.getByRole('combobox', { name: 'Client upstream' }), {
      target: { value: 'https://cloudflare-dns.com/dns-query' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add routing rule' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))

    await waitFor(() => {
      expect(logsApi.saveUpstreams).toHaveBeenCalledWith(
        ['https://cloudflare-dns.com/dns-query'],
        { 'https://cloudflare-dns.com/dns-query': 'Cloudflare' },
        [],
        [
          { client: '192.168.10.10', upstreams: ['https://cloudflare-dns.com/dns-query'] },
          { client: '192.168.10.19', upstreams: ['https://cloudflare-dns.com/dns-query'] },
          { client: '192.168.10.30', upstreams: ['https://cloudflare-dns.com/dns-query'] },
        ],
        [],
        undefined,
        [],
      )
    })
  })

  it('rejects an invalid client range before saving', async () => {
    render(<UpstreamSettings />)

    await screen.findByRole('textbox', { name: 'Alias for https://cloudflare-dns.com/dns-query' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Client IP or subnet' }), {
      target: { value: '192.168.10.8-1' },
    })
    fireEvent.change(screen.getByRole('combobox', { name: 'Client upstream' }), {
      target: { value: 'https://cloudflare-dns.com/dns-query' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add routing rule' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid IPv4 range')
    expect(screen.queryByRole('button', { name: 'Remove client upstream rule 192.168.10.8' })).not.toBeInTheDocument()
  })

  it('assigns multiple resolvers to one client rule', async () => {
    vi.mocked(logsApi.getUpstreamConfig).mockResolvedValueOnce({
      upstreams: ['https://cloudflare-dns.com/dns-query', 'tcp-tls:dns.google:853'],
      clientDoHResolvers: [],
      upstreamRoutes: [],
      upstreamAliases: { 'https://cloudflare-dns.com/dns-query': 'Cloudflare' },
      bootstrapDns: [],
    })
    render(<UpstreamSettings />)

    await screen.findByRole('textbox', { name: 'Alias for https://cloudflare-dns.com/dns-query' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Client IP or subnet' }), {
      target: { value: '192.168.0.20' },
    })
    fireEvent.change(screen.getByRole('combobox', { name: 'Client upstream' }), {
      target: { value: 'https://cloudflare-dns.com/dns-query' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add routing rule' }))

    fireEvent.change(screen.getByRole('textbox', { name: 'Client IP or subnet' }), {
      target: { value: '192.168.0.20' },
    })
    fireEvent.change(screen.getByRole('combobox', { name: 'Client upstream' }), {
      target: { value: 'tcp-tls:dns.google:853' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add routing rule' }))

    expect(screen.getByRole('button', { name: 'Remove resolver dns.google (DoT) from 192.168.0.20' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))

    await waitFor(() => {
      expect(logsApi.saveUpstreams).toHaveBeenCalledWith(
        ['https://cloudflare-dns.com/dns-query', 'tcp-tls:dns.google:853'],
        { 'https://cloudflare-dns.com/dns-query': 'Cloudflare' },
        [],
        [{ client: '192.168.0.20', upstreams: ['https://cloudflare-dns.com/dns-query', 'tcp-tls:dns.google:853'] }],
        [],
        undefined,
        [],
      )
    })
  })

  it('reports when saved settings were not applied to Blocky', async () => {
    vi.mocked(logsApi.saveUpstreams).mockResolvedValueOnce({
      upstreams: ['https://cloudflare-dns.com/dns-query'],
      clientDoHResolvers: [],
      upstreamRoutes: [],
      upstreamAliases: { 'https://cloudflare-dns.com/dns-query': 'Cloudflare' },
      bootstrapDns: [],
      reload: { ok: true, message: 'Blocky reload skipped: BLOCKY_URL not configured (placeholder mode)' },
    })
    render(<UpstreamSettings />)

    await screen.findByRole('textbox', { name: 'Alias for https://cloudflare-dns.com/dns-query' })
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Settings saved, but Blocky was not updated')
  })

  it('keeps a routing-only DoH resolver out of default upstreams and offers it for client routing', async () => {
    render(<UpstreamSettings />)

    await screen.findByRole('textbox', { name: 'Alias for https://cloudflare-dns.com/dns-query' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Routing-only resolver endpoint' }), {
      target: { value: 'https://family-dns.example/dns-query' },
    })
    fireEvent.change(screen.getByRole('textbox', { name: 'Routing-only resolver alias' }), {
      target: { value: 'Family DoH' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add routing resolver' }))
    expect(screen.getByRole('option', { name: 'Family DoH' })).toBeInTheDocument()

    fireEvent.change(screen.getByRole('textbox', { name: 'Client IP or subnet' }), {
      target: { value: '192.168.0.10' },
    })
    fireEvent.change(screen.getByRole('combobox', { name: 'Client upstream' }), {
      target: { value: 'https://family-dns.example/dns-query' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add routing rule' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))

    await waitFor(() => {
      expect(logsApi.saveUpstreams).toHaveBeenCalledWith(
        ['https://cloudflare-dns.com/dns-query'],
        { 'https://cloudflare-dns.com/dns-query': 'Cloudflare' },
        [],
        [{ client: '192.168.0.10', upstreams: ['https://family-dns.example/dns-query'] }],
        [{ upstream: 'https://family-dns.example/dns-query', alias: 'Family DoH' }],
        undefined,
        [],
      )
    })
  })

  it('allows a plain DNS IP as a routing-only resolver', async () => {
    render(<UpstreamSettings />)

    await screen.findByRole('textbox', { name: 'Alias for https://cloudflare-dns.com/dns-query' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Routing-only resolver endpoint' }), {
      target: { value: '1.1.1.1' },
    })
    fireEvent.change(screen.getByRole('textbox', { name: 'Routing-only resolver alias' }), {
      target: { value: 'Cloudflare IPv4' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add routing resolver' }))
    expect(screen.getByRole('option', { name: 'Cloudflare IPv4' })).toBeInTheDocument()

    fireEvent.change(screen.getByRole('textbox', { name: 'Client IP or subnet' }), {
      target: { value: '192.168.0.10' },
    })
    fireEvent.change(screen.getByRole('combobox', { name: 'Client upstream' }), {
      target: { value: '1.1.1.1' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add routing rule' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))

    await waitFor(() => {
      expect(logsApi.saveUpstreams).toHaveBeenCalledWith(
        ['https://cloudflare-dns.com/dns-query'],
        { 'https://cloudflare-dns.com/dns-query': 'Cloudflare' },
        [],
        [{ client: '192.168.0.10', upstreams: ['1.1.1.1'] }],
        [{ upstream: '1.1.1.1', alias: 'Cloudflare IPv4' }],
        undefined,
        [],
      )
    })
  })

  it('saves the selected global upstream strategy', async () => {
    render(<UpstreamSettings />)

    await screen.findByRole('textbox', { name: 'Alias for https://cloudflare-dns.com/dns-query' })
    fireEvent.change(screen.getByRole('combobox', { name: 'Upstream strategy' }), {
      target: { value: 'strict' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))

    await waitFor(() => {
      expect(logsApi.saveUpstreams).toHaveBeenCalledWith(
        ['https://cloudflare-dns.com/dns-query'],
        { 'https://cloudflare-dns.com/dns-query': 'Cloudflare' },
        [],
        [],
        [],
        'strict',
        [],
      )
    })
  })

  const routingResolvers = [
    { upstream: '192.168.178.1', alias: 'Router' },
    { upstream: 'tcp-tls:dns.example:853', alias: 'Home DoT' },
    { upstream: '1.1.1.1', alias: 'Cloudflare IPv4' },
    { upstream: 'https://family.example/dns-query', alias: 'Family DoH' },
  ]

  const loadWithRoutingResolvers = () => {
    vi.mocked(logsApi.getUpstreamConfig).mockResolvedValueOnce({
      upstreams: ['https://cloudflare-dns.com/dns-query'],
      clientDoHResolvers: routingResolvers,
      upstreamRoutes: [],
      conditionalUpstreams: [],
      upstreamAliases: { 'https://cloudflare-dns.com/dns-query': 'Cloudflare' },
      bootstrapDns: [],
    })
  }

  it('adds a domain rule that sends a domain and its subdomains to selected routing-only resolvers', async () => {
    loadWithRoutingResolvers()
    render(<UpstreamSettings />)

    await screen.findByRole('textbox', { name: 'Alias for https://cloudflare-dns.com/dns-query' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Domain or TLD' }), {
      target: { value: '*.Fritz.Box.' },
    })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Router' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Home DoT' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add domain rule' }))

    expect(screen.getByText('fritz.box')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))

    await waitFor(() => {
      expect(logsApi.saveUpstreams).toHaveBeenCalledWith(
        ['https://cloudflare-dns.com/dns-query'],
        { 'https://cloudflare-dns.com/dns-query': 'Cloudflare' },
        [],
        [],
        routingResolvers,
        undefined,
        [{ domain: 'fritz.box', upstreams: ['192.168.178.1', 'tcp-tls:dns.example:853'] }],
      )
    })
  })

  it('allows at most three routing-only resolvers per domain rule', async () => {
    loadWithRoutingResolvers()
    render(<UpstreamSettings />)

    await screen.findByRole('textbox', { name: 'Alias for https://cloudflare-dns.com/dns-query' })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Router' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Home DoT' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Cloudflare IPv4' }))

    expect(screen.getByRole('checkbox', { name: 'Family DoH' })).toBeDisabled()
  })

  it('rejects an invalid domain for a domain rule', async () => {
    loadWithRoutingResolvers()
    render(<UpstreamSettings />)

    await screen.findByRole('textbox', { name: 'Alias for https://cloudflare-dns.com/dns-query' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Domain or TLD' }), {
      target: { value: 'not a domain' },
    })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Router' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add domain rule' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a valid domain or TLD')
    expect(screen.queryByRole('button', { name: /Remove domain rule/ })).not.toBeInTheDocument()
  })

  it('drops a removed routing-only resolver from domain rules', async () => {
    loadWithRoutingResolvers()
    render(<UpstreamSettings />)

    await screen.findByRole('textbox', { name: 'Alias for https://cloudflare-dns.com/dns-query' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Domain or TLD' }), {
      target: { value: 'fritz.box' },
    })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Router' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Home DoT' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add domain rule' }))

    fireEvent.click(screen.getByRole('button', { name: 'Remove routing resolver Router' }))
    expect(screen.getByRole('button', { name: 'Remove domain rule fritz.box' })).toBeInTheDocument()
    expect(screen.getByText('Home DoT', { selector: 'p' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Remove routing resolver Home DoT' }))
    expect(screen.queryByRole('button', { name: 'Remove domain rule fritz.box' })).not.toBeInTheDocument()
  })
})
