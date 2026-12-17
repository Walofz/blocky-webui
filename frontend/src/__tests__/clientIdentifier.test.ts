import { describe, expect, it } from 'vitest'
import { expandClientIdentifiers } from '../utils/clientIdentifier'

describe('expandClientIdentifiers', () => {
  it('expands last-octet IPv4 ranges and comma-separated lists', () => {
    expect(expandClientIdentifiers('192.168.10.1-3')).toEqual([
      '192.168.10.1',
      '192.168.10.2',
      '192.168.10.3',
    ])
    expect(expandClientIdentifiers('192.168.10.10, 192.168.10.19,192.168.10.30')).toEqual([
      '192.168.10.10',
      '192.168.10.19',
      '192.168.10.30',
    ])
  })

  it('expands full IPv4 ranges across octets and de-duplicates results', () => {
    expect(expandClientIdentifiers('10.0.0.254-10.0.1.1,10.0.1.0')).toEqual([
      '10.0.0.254',
      '10.0.0.255',
      '10.0.1.0',
      '10.0.1.1',
    ])
  })

  it('keeps single IPs, IPv6 addresses, and CIDR subnets intact', () => {
    expect(expandClientIdentifiers('192.168.1.5,192.168.0.0/24,2001:db8::1')).toEqual([
      '192.168.1.5',
      '192.168.0.0/24',
      '2001:db8::1',
    ])
  })

  it('rejects invalid ranges, invalid tokens, and oversized ranges', () => {
    expect(() => expandClientIdentifiers('192.168.10.8-1')).toThrow(/Invalid IPv4 range/)
    expect(() => expandClientIdentifiers('not-a-client')).toThrow(/Invalid client/)
    expect(() => expandClientIdentifiers('192.168.10.1-129')).toThrow(/at most 128 client rules/)
  })
})
