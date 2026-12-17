import net from 'net'

export const MAX_CLIENT_UPSTREAM_RULES = 128

function parseIpv4Octet(value: string): number | null {
  if (!/^\d{1,3}$/.test(value)) return null
  const octet = Number(value)
  return octet >= 0 && octet <= 255 ? octet : null
}

export function isClientIpOrCidr(value: string): boolean {
  const [address, prefixText, ...extra] = value.split('/')
  if (extra.length > 0) return false

  const version = net.isIP(address)
  if (!version) return false
  if (prefixText === undefined) return true

  const prefix = Number(prefixText)
  return /^\d+$/.test(prefixText) && Number.isInteger(prefix) && prefix >= 0 && prefix <= (version === 4 ? 32 : 128)
}

function ipv4ToBigInt(value: string): bigint {
  return value.split('.').reduce((accumulator, part) => (accumulator << 8n) + BigInt(Number(part)), 0n)
}

function bigIntToIpv4(value: bigint): string {
  return [24n, 16n, 8n, 0n]
    .map((shift) => Number((value >> shift) & 255n))
    .join('.')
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
    if (net.isIP(startIp) !== 4 || net.isIP(endIp) !== 4) {
      throw new Error(`Invalid IPv4 range "${token}"`)
    }

    const start = ipv4ToBigInt(startIp)
    const end = ipv4ToBigInt(endIp)
    if (start > end) {
      throw new Error(`Invalid IPv4 range "${token}"`)
    }

    const count = end - start + 1n
    if (count > BigInt(maxResults)) {
      throw new Error(`Range "${token}" expands to ${count.toString()} addresses; at most ${maxResults} client rules are allowed. Use CIDR notation for larger ranges.`)
    }

    const result: string[] = []
    for (let current = start; current <= end; current += 1n) {
      result.push(bigIntToIpv4(current))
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
