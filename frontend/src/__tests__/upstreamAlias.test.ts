import { describe, expect, it } from 'vitest'
import { findConditionalRule, normalizeUpstream, resolveUpstreamAlias } from '../utils/upstreamAlias'

describe('resolveUpstreamAlias', () => {
  it('matches an exact alias first', () => {
    expect(resolveUpstreamAlias('1.1.1.1', { '1.1.1.1': 'Cloudflare' })).toBe('Cloudflare')
  })

  it('matches DoT when the log omits the default port', () => {
    expect(resolveUpstreamAlias('tcp-tls:dns.google', { 'tcp-tls:dns.google:853': 'ggDNS (DoT)' })).toBe('ggDNS (DoT)')
  })

  it('matches DoT when the configured resolver omits the default port', () => {
    expect(resolveUpstreamAlias('tcp-tls:dns.google:853', { 'tcp-tls:dns.google': 'ggDNS (DoT)' })).toBe('ggDNS (DoT)')
  })

  it('matches plain DNS ignoring the scheme and default port', () => {
    expect(resolveUpstreamAlias('1.1.1.1', { 'tcp+udp:1.1.1.1:53': 'Cloudflare IPv4' })).toBe('Cloudflare IPv4')
  })

  it('matches DoH ignoring a trailing slash', () => {
    expect(resolveUpstreamAlias('https://dns.google/dns-query/', { 'https://dns.google/dns-query': 'Google DoH' })).toBe('Google DoH')
  })

  it('returns undefined when nothing matches', () => {
    expect(resolveUpstreamAlias('9.9.9.9', { '1.1.1.1': 'Cloudflare' })).toBeUndefined()
  })
})

describe('normalizeUpstream', () => {
  it('normalizes equivalent DoT forms', () => {
    expect(normalizeUpstream('tcp-tls:dns.google')).toBe(normalizeUpstream('tcp-tls:dns.google:853'))
  })

  it('normalizes equivalent plain DNS forms', () => {
    expect(normalizeUpstream('1.1.1.1')).toBe(normalizeUpstream('tcp+udp:1.1.1.1:53'))
  })
})

describe('findConditionalRule', () => {
  const rules = [
    { domain: 'fritz.box', upstreams: ['192.168.178.1'] },
    { domain: 'nas.fritz.box', upstreams: ['192.168.178.2'] },
    { domain: 'googleapis.com', upstreams: ['https://dns.example/dns-query'] },
  ]

  it('matches the domain itself and its subdomains', () => {
    expect(findConditionalRule('fritz.box', rules)?.domain).toBe('fritz.box')
    expect(findConditionalRule('www.googleapis.com', rules)?.domain).toBe('googleapis.com')
  })

  it('prefers the most specific matching domain', () => {
    expect(findConditionalRule('backup.nas.fritz.box', rules)?.domain).toBe('nas.fritz.box')
  })

  it('does not match a domain that only ends with the same letters', () => {
    expect(findConditionalRule('notgoogleapis.com', rules)).toBeUndefined()
  })

  it('ignores case and a trailing dot in the query name', () => {
    expect(findConditionalRule('WWW.GoogleAPIs.com.', rules)?.domain).toBe('googleapis.com')
  })
})
