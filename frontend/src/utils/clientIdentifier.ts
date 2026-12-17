export const MAX_CLIENT_UPSTREAM_RULES = 128

function parseIpv4Octet(value: string): number | null {
  if (!/^\d{1,3}$/.test(value)) return null
  const octet = Number(value)
  return octet >= 0 && octet <= 255 ? octet : null
}

function isIpv4Address(value: string): boolean {
  const parts = value.split('.')
  return parts.length === 4 && parts.every((part) => parseIpv4Octet(part) !== null)
}

function isIpv6Address(value: string): boolean {
  if (!value.includes(':')) return false
  try {
    const url = new URL(`http://[${value}]/`)
    return url.hostname.startsWith('[')
  } catch {
    return false
  }
}

function isClientIpOrCidr(value: string): boolean {
  const parts = value.split('/')
  if (parts.length > 2) return false

  const [address, prefixText] = parts
  const ipv4 = isIpv4Address(address)
  if (!ipv4 && !isIpv6Address(address)) return false
  if (prefixText === undefined) return true

  if (!/^\d+$/.test(prefixText)) return false
  const prefix = Number(prefixText)
  const maxPrefix = ipv4 ? 32 : 128
  return Number.isInteger(prefix) && prefix >= 0 && prefix <= maxPrefix
}

function ipv4ToNumber(value: string): number {
  return value.split('.').reduce((accumulator, part) => accumulator * 256 + Number(part), 0)
}

function numberToIpv4(value: number): string {
  return [24, 16, 8, 0].map((shift) => Math.floor(value / 2 ** shift) % 256).join('.')
}

function expandRange(token: string, maxResults: number): string[] | null {
  // Last-octet shorthand: 192.168.10.1-8
  const shorthand = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\s*-\s*(\d{1,3})$/.exec(token)
  if (shorthand) {
    const prefixOctets = shorthand.slice(1, 4).map(parseIpv4Octet)
    const start = parseIpv4Octet(shorthand[4])
    const end = parseIpv4Octet(shorthand[5])
    if (prefixOctets.some((value) => value === null) || start === null || end === null || start > end) {
      throw new Error(`Invalid IPv4 range "${token}"`)
    }

    const count = end - start + 1
    if (count > maxResults) {
      throw new Error(`Range "${token}" expands to ${count} addresses; at most ${maxResults} client rules are allowed. Use CIDR notation for larger ranges.`)
    }

    const prefix = prefixOctets.join('.')
    return Array.from({ length: count }, (_, index) => `${prefix}.${start + index}`)
  }

  // Full IPv4 range: 192.168.10.1-192.168.10.8
  const full = /^((?:\d{1,3}\.){3}\d{1,3})\s*-\s*((?:\d{1,3}\.){3}\d{1,3})$/.exec(token)
  if (full) {
    const startIp = full[1]
    const endIp = full[2]
    if (!isIpv4Address(startIp) || !isIpv4Address(endIp)) {
      throw new Error(`Invalid IPv4 range "${token}"`)
    }

    const start = ipv4ToNumber(startIp)
    const end = ipv4ToNumber(endIp)
    if (start > end) {
      throw new Error(`Invalid IPv4 range "${token}"`)
    }

    const count = end - start + 1
    if (count > maxResults) {
      throw new Error(`Range "${token}" expands to ${count} addresses; at most ${maxResults} client rules are allowed. Use CIDR notation for larger ranges.`)
    }

    const result: string[] = []
    for (let current = start; current <= end; current += 1) {
      result.push(numberToIpv4(current))
    }
    return result
  }

  return null
}

export function expandClientIdentifiers(input: string, maxResults = MAX_CLIENT_UPSTREAM_RULES): string[] {
  const tokens = input
    .split(/[\n,;]+/)
    .map((token) => token.trim())
    .filter(Boolean)

  if (tokens.length === 0) {
    throw new Error('Client identifier is required')
  }

  const clients: string[] = []
  const seen = new Set<string>()
  const add = (client: string) => {
    if (seen.has(client)) return
    seen.add(client)
    clients.push(client)
    if (clients.length > maxResults) {
      throw new Error(`At most ${maxResults} client rules are allowed`)
    }
  }

  for (const token of tokens) {
    if (isClientIpOrCidr(token)) {
      add(token)
      continue
    }

    const expanded = expandRange(token, maxResults)
    if (expanded) {
      for (const client of expanded) add(client)
      continue
    }

    throw new Error(`Invalid client "${token}". Use an IP address, CIDR subnet, comma-separated list, or range like 192.168.10.1-8`)
  }

  return clients
}
