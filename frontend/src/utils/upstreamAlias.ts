import type { UpstreamAliases } from '../api/client'

/**
 * Canonical form used to match a logged upstream against configured resolvers.
 * Blocky may log DoT without the default :853 port, plain DNS without the scheme
 * or :53, and DoH with or without a trailing slash.
 */
export function normalizeUpstream(value: string): string {
  const trimmed = value.trim()

  const dot = /^tcp-tls:(\[[^\]]+\]|[^:]+)(?::(\d+))?$/i.exec(trimmed)
  if (dot) {
    const host = dot[1].replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '')
    return `tcp-tls:${host}:${dot[2] ?? '853'}`
  }

  const plain = /^(?:(?:tcp\+udp|udp|tcp):)?(\[[^\]]+\]|(?:\d{1,3}\.){3}\d{1,3}|[a-f0-9:]+)(?::(\d+))?$/i.exec(trimmed)
  if (plain) {
    const host = plain[1].replace(/^\[|\]$/g, '').toLowerCase()
    return `plain:${host}:${plain[2] ?? '53'}`
  }

  if (/^https:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed)
      const path = url.pathname.replace(/\/$/, '')
      return `https:${url.hostname.toLowerCase()}${url.port ? `:${url.port}` : ''}${path}`
    } catch {
      return trimmed.toLowerCase()
    }
  }

  return trimmed.toLowerCase()
}

/**
 * Finds the alias configured for an upstream, tolerating default-port and
 * scheme differences between the config and Blocky's query log.
 */
export function resolveUpstreamAlias(upstream: string, aliases: UpstreamAliases): string | undefined {
  const exact = aliases[upstream]?.trim()
  if (exact) return exact

  const target = normalizeUpstream(upstream)
  for (const [configured, alias] of Object.entries(aliases)) {
    const trimmed = alias.trim()
    if (trimmed && normalizeUpstream(configured) === target) return trimmed
  }

  return undefined
}

/**
 * Blocky logs a query answered by a conditional rule only as the reason "CONDITIONAL",
 * without the resolver. The rule that applies is the most specific one whose domain
 * equals the query name or is a parent of it (e.g. "fritz.box" covers "nas.fritz.box").
 */
export function findConditionalRule<T extends { domain: string }>(domain: string, rules: T[]): T | undefined {
  const name = domain.trim().toLowerCase().replace(/\.$/, '')
  let best: T | undefined
  for (const rule of rules) {
    const ruleDomain = rule.domain.toLowerCase()
    if (name !== ruleDomain && !name.endsWith(`.${ruleDomain}`)) continue
    if (!best || ruleDomain.length > best.domain.length) best = rule
  }
  return best
}
