import assert from 'assert'
import fs from 'fs'
import os from 'os'
import path from 'path'
import net from 'net'
import { execFileSync } from 'child_process'
import yaml from 'js-yaml'

function ipv4InCidr(ip: string, cidr: string): boolean {
  const [network, prefixText] = cidr.split('/')
  if (net.isIP(network) !== 4) {
    return false
  }

  const prefix = Number(prefixText)
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32 || net.isIP(ip) !== 4) {
    return false
  }

  const ipParts = ip.split('.').map(Number)
  const networkParts = network.split('.').map(Number)
  const ipValue = ipParts.reduce((accumulator, part) => (accumulator << 8) + part, 0) >>> 0
  const networkValue = networkParts.reduce((accumulator, part) => (accumulator << 8) + part, 0) >>> 0
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0

  return (ipValue & mask) === (networkValue & mask)
}

function main() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'blocky-generate-'))

  const custom = {
    version: 1,
    adsProfiles: [
      {
        name: 'allow-pr',
        type: 'allow',
        blocklists: ['https://example.com/allow.txt', 'pornhub.com', 'pornhub.org'],
      },
    ],
    groups: [
      {
        name: 'allow-only',
        adsProfiles: ['allow-pr'],
        clients: ['127.0.0.1'],
      },
      {
        name: 'subnet-ads',
        adsProfiles: ['allow-pr'],
        clients: ['192.168.20.240'],
      },
      {
        name: 'subnet-block',
        adsProfiles: ['ads-basic'],
        clients: ['192.168.20.0/24'],
      },
    ],
    upstreams: ['https://dns.google/dns-query', 'tcp-tls:1.1.1.1:853'],
    upstreamStrategy: 'strict',
    clientDoHResolvers: [{ upstream: 'https://unused.example/dns-query', alias: 'Unused DoH' }],
    upstreamRoutes: [
      { client: '192.168.0.0/24', upstreams: ['https://dns.google/dns-query'] },
      { client: '192.168.0.5', upstreams: ['tcp-tls:1.1.1.1:853', 'https://dns.google/dns-query'] },
    ],
    bootstrapDns: [{ upstream: 'tcp-tls:dns.google:853', ips: ['8.8.8.8'] }],
    statisticsEnabled: true,
    dnsRecords: [],
  }

  const base = {
    blocking: {
      blockType: 'nxDomain',
    },
    statistics: { enable: false },
  }

  fs.writeFileSync(path.join(tempDir, 'custom.yaml'), yaml.dump(custom), 'utf8')
  fs.writeFileSync(path.join(tempDir, 'config.yaml'), yaml.dump(base), 'utf8')

  execFileSync('node', ['-r', 'ts-node/register/transpile-only', 'src/generate-blocky-config.ts'], {
    cwd: path.join(__dirname, '..', '..'),
    env: {
      ...process.env,
      CONFIG_DIR: tempDir,
    },
    stdio: 'pipe',
  })

  const generatedPath = path.join(tempDir, 'config.generated.yaml')
  const generatedText = fs.readFileSync(generatedPath, 'utf8')
  const generated = yaml.load(generatedText) as {
    blocking?: {
      allowlists?: Record<string, string[]>
      clientGroupsBlock?: Record<string, string[]>
    }
    upstreams?: { strategy?: string; groups?: Record<string, string[]> }
    bootstrapDns?: Array<{ upstream?: string; ips?: string[] }>
    statistics?: { enable?: boolean }
  }

  const allowEntries = generated.blocking?.allowlists?.['allow-pr'] ?? []

  assert(allowEntries.includes('https://example.com/allow.txt'), 'URL source should stay as URL source')
  assert(allowEntries.some((entry) => entry.includes('pornhub.com') && entry.includes('pornhub.org') && entry.includes('\n')), 'Plain domains should be grouped into one inline list block')
  assert(!allowEntries.includes('pornhub.com'), 'Plain domain must not be emitted as a direct source item')
  assert(!allowEntries.includes('pornhub.org'), 'Plain domain must not be emitted as a direct source item')

  const clientGroupsBlock = generated.blocking?.clientGroupsBlock ?? {}
  const subnetEntries = Object.entries(clientGroupsBlock)
    .filter(([, profiles]) => profiles.length === 1 && profiles[0] === 'ads-basic')
    .map(([identifier]) => identifier)

  assert.deepStrictEqual(clientGroupsBlock['192.168.20.240'], ['allow-pr'], 'exact IP should still be present with the allow profile')
  assert(!subnetEntries.includes('192.168.20.0/24'), 'overlapping CIDR should be rewritten instead of kept verbatim')
  assert(subnetEntries.length > 0, 'overlapping CIDR should be split into one or more narrower ranges')
  assert(!subnetEntries.some((identifier) => identifier.includes('/') && ipv4InCidr('192.168.20.240', identifier)), 'split CIDRs must not include the exception IP')
  assert.strictEqual(generated.upstreams?.strategy, 'strict')
  assert.deepStrictEqual(generated.upstreams?.groups?.default, ['https://dns.google/dns-query', 'tcp-tls:1.1.1.1:853'])
  assert.deepStrictEqual(generated.upstreams?.groups?.['192.168.0.0/24'], ['https://dns.google/dns-query'])
  assert.deepStrictEqual(generated.upstreams?.groups?.['192.168.0.5'], ['tcp-tls:1.1.1.1:853', 'https://dns.google/dns-query'])
  assert(!generated.upstreams?.groups?.['https://unused.example/dns-query'], 'unused routing DoH must not create an upstream group')
  assert.deepStrictEqual(generated.bootstrapDns, [{ upstream: 'tcp-tls:dns.google:853', ips: ['8.8.8.8'] }])
  assert.strictEqual(generated.statistics?.enable, true)

  const { bootstrapDns: _configuredBootstrapDns, ...customWithoutBootstrap } = custom
  fs.writeFileSync(path.join(tempDir, 'custom.yaml'), yaml.dump(customWithoutBootstrap), 'utf8')
  execFileSync('node', ['-r', 'ts-node/register/transpile-only', 'src/generate-blocky-config.ts'], {
    cwd: path.join(__dirname, '..', '..'),
    env: {
      ...process.env,
      CONFIG_DIR: tempDir,
    },
    stdio: 'pipe',
  })
  const generatedDefaults = yaml.load(fs.readFileSync(generatedPath, 'utf8')) as typeof generated
  assert.deepStrictEqual(generatedDefaults.bootstrapDns, [
    { upstream: '1.1.1.1' },
    { upstream: '8.8.8.8' },
  ], 'missing bootstrap DNS should use the defaults during generation')

  fs.writeFileSync(path.join(tempDir, 'custom.yaml'), yaml.dump({ ...customWithoutBootstrap, bootstrapDns: [] }), 'utf8')
  execFileSync('node', ['-r', 'ts-node/register/transpile-only', 'src/generate-blocky-config.ts'], {
    cwd: path.join(__dirname, '..', '..'),
    env: {
      ...process.env,
      CONFIG_DIR: tempDir,
    },
    stdio: 'pipe',
  })
  const generatedWithoutBootstrap = yaml.load(fs.readFileSync(generatedPath, 'utf8')) as typeof generated
  assert.strictEqual(generatedWithoutBootstrap.bootstrapDns, undefined, 'an explicit empty bootstrap list should stay empty')

  fs.rmSync(tempDir, { recursive: true, force: true })
  console.log('generate-blocky-config smoke test: ALL PASSED')
}

main()
