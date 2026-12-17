import assert from 'assert'
import fs from 'fs'
import os from 'os'
import path from 'path'
import yaml from 'js-yaml'
import { generateBlockyConfig } from '../generateService'
import { BootstrapDnsSchema, ConditionalUpstreamsSchema, CustomConfig, CustomConfigSchema, ListUpdateScheduleSchema, UpstreamRoutesSchema, UpstreamSchema, validateCustomConfig } from '../../config/schema'

function main() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'blocky-generate-'))
  fs.writeFileSync(path.join(tempDir, 'config.yaml'), 'blocking:\n  blockType: nxDomain\nstatistics:\n  enable: true\n', 'utf8')

  assert.deepStrictEqual(UpstreamSchema.parse([
    'https://dns.google/dns-query',
    'tcp-tls:1.1.1.1:853',
  ]), ['https://dns.google/dns-query', 'tcp-tls:1.1.1.1:853'])
  assert.deepStrictEqual(CustomConfigSchema.parse({}).bootstrapDns, [
    { upstream: '1.1.1.1' },
    { upstream: '8.8.8.8' },
  ])
  assert.deepStrictEqual(CustomConfigSchema.parse({ bootstrapDns: [] }).bootstrapDns, [])
  assert.deepStrictEqual(CustomConfigSchema.parse({}).conditionalUpstreams, [])
  assert.deepStrictEqual(CustomConfigSchema.parse({}).upstreamRoutes, [])
  assert.deepStrictEqual(UpstreamRoutesSchema.parse([
    { client: '192.168.10.1-3', upstream: '1.1.1.1' },
    { client: '192.168.10.10, 192.168.10.19,192.168.10.30', upstreams: ['1.1.1.1', '8.8.8.8'] },
    { client: '10.0.0.250-10.0.1.1', upstreams: ['1.1.1.1'] },
  ]), [
    { client: '192.168.10.1', upstreams: ['1.1.1.1'] },
    { client: '192.168.10.2', upstreams: ['1.1.1.1'] },
    { client: '192.168.10.3', upstreams: ['1.1.1.1'] },
    { client: '192.168.10.10', upstreams: ['1.1.1.1', '8.8.8.8'] },
    { client: '192.168.10.19', upstreams: ['1.1.1.1', '8.8.8.8'] },
    { client: '192.168.10.30', upstreams: ['1.1.1.1', '8.8.8.8'] },
    { client: '10.0.0.250', upstreams: ['1.1.1.1'] },
    { client: '10.0.0.251', upstreams: ['1.1.1.1'] },
    { client: '10.0.0.252', upstreams: ['1.1.1.1'] },
    { client: '10.0.0.253', upstreams: ['1.1.1.1'] },
    { client: '10.0.0.254', upstreams: ['1.1.1.1'] },
    { client: '10.0.0.255', upstreams: ['1.1.1.1'] },
    { client: '10.0.1.0', upstreams: ['1.1.1.1'] },
    { client: '10.0.1.1', upstreams: ['1.1.1.1'] },
  ], 'client routing should expand IPv4 ranges and comma-separated lists')
  assert.deepStrictEqual(
    UpstreamRoutesSchema.parse([{ client: '192.168.10.1-3,192.168.10.2', upstreams: ['1.1.1.1'] }]).map((route) => route.client),
    ['192.168.10.1', '192.168.10.2', '192.168.10.3'],
    'expanded client identifiers should be de-duplicated',
  )
  assert.throws(() => UpstreamRoutesSchema.parse([{ client: '192.168.10.8-1', upstreams: ['1.1.1.1'] }]))
  assert.throws(() => UpstreamRoutesSchema.parse([{ client: '192.168.10.1-129', upstreams: ['1.1.1.1'] }]))
  assert.throws(() => UpstreamRoutesSchema.parse([{ client: 'not-a-client', upstreams: ['1.1.1.1'] }]))
  assert.deepStrictEqual(ConditionalUpstreamsSchema.parse([
    { domain: '*.Fritz.Box.', upstreams: ['192.168.178.1', '192.168.178.1', 'tcp-tls:dns.example:853'] },
    { domain: 'lan', upstreams: ['https://dns.example/dns-query'] },
  ]), [
    { domain: 'fritz.box', upstreams: ['192.168.178.1', 'tcp-tls:dns.example:853'] },
    { domain: 'lan', upstreams: ['https://dns.example/dns-query'] },
  ], 'conditional domains should be normalized and upstreams de-duplicated')
  assert.throws(() => ConditionalUpstreamsSchema.parse([{ domain: 'bad domain', upstreams: ['1.1.1.1'] }]))
  assert.throws(() => ConditionalUpstreamsSchema.parse([{ domain: 'fritz.box', upstreams: [] }]))
  assert.throws(() => BootstrapDnsSchema.parse([{ upstream: 'https://dns.google/dns-query' }]))
  assert.deepStrictEqual(ListUpdateScheduleSchema.parse(undefined), {
    enabled: false,
    cronExpression: '0 3 * * *',
  })
  assert.strictEqual(ListUpdateScheduleSchema.parse({ enabled: true, cronExpression: '0 */6 * * *' }).enabled, true)
  assert.throws(() => ListUpdateScheduleSchema.parse({ enabled: true, cronExpression: 'not a cron' }))

  const custom: CustomConfig = {
    version: 1,
    adsProfiles: [
      {
        name: 'ads-basic',
        blocklists: ['https://example.com/ads.txt'],
        allowlists: [],
      },
      {
        name: 'allow-empty',
        blocklists: [],
        allowlists: [],
      },
      {
        name: 'allow-pr',
        blocklists: [],
        allowlists: ['pornhub.com', 'pornhub.org'],
      },
    ],
    groups: [
      {
        name: 'ads',
        adsProfiles: ['ads-basic', 'allow-empty', 'allow-pr'],
        clients: ['127.0.0.1'],
      },
    ],
    clientNames: {},
    upstreams: ['https://dns.google/dns-query', 'tcp-tls:1.1.1.1:853'],
    clientDoHResolvers: [
      { upstream: 'https://doh-only.example/dns-query', alias: 'Client DoH' },
      { upstream: 'https://unused.example/dns-query', alias: 'Unused DoH' },
      { upstream: '192.168.178.1', alias: 'Router' },
      { upstream: 'tcp-tls:dns.example:853', alias: 'Home DoT' },
    ],
    upstreamRoutes: [
      { client: '192.168.0.0/24', upstreams: ['https://dns.google/dns-query'] },
      { client: '192.168.0.5', upstreams: ['tcp-tls:1.1.1.1:853', 'https://dns.google/dns-query'] },
      { client: '192.168.0.10', upstreams: ['https://doh-only.example/dns-query'] },
    ],
    conditionalUpstreams: [
      { domain: 'fritz.box', upstreams: ['192.168.178.1'] },
      { domain: '168.192.in-addr.arpa', upstreams: ['192.168.178.1', 'tcp-tls:dns.example:853'] },
    ],
    upstreamAliases: {},
    upstreamStrategy: 'strict',
    statisticsEnabled: false,
    bootstrapDns: [
      { upstream: 'https://1.1.1.1/dns-query' },
      { upstream: 'tcp-tls:dns.google:853', ips: ['8.8.8.8', '8.8.4.4'] },
      { resolvFile: '/etc/resolv.conf' },
    ],
    listUpdateSchedule: { enabled: false, cronExpression: '0 3 * * *' },
    dnsRecords: [],
  }

  const outPath = generateBlockyConfig(custom, tempDir)
  const generatedRaw = fs.readFileSync(outPath, 'utf8')
  const generated = yaml.load(generatedRaw.replace(/^#.*\n/gm, '')) as {
    blocking: {
      denylists?: Record<string, string[]>
      allowlists?: Record<string, string[]>
      clientGroupsBlock?: Record<string, string[]>
    }
    upstreams?: { strategy?: string; groups?: Record<string, string[]> }
    conditional?: { mapping?: Record<string, string> }
    bootstrapDns?: Array<{ upstream?: string; ips?: string[]; resolvFile?: string }>
    statistics?: { enable?: boolean }
  }

  assert(generated.blocking.denylists?.['ads-basic'], 'ads-basic should be generated under denylists')
  assert(generated.blocking.allowlists?.['allow-pr'], 'allow-pr should be generated under allowlists')
  assert(!generated.blocking.allowlists?.['allow-empty'], 'empty allow profile should not be generated under allowlists')
  assert.deepStrictEqual(generated.blocking.clientGroupsBlock?.['127.0.0.1'], ['ads-basic', 'allow-empty', 'allow-pr'])
  assert.strictEqual(generated.blocking.allowlists?.['allow-pr'][0], 'pornhub.com\npornhub.org\n')
  assert.strictEqual(generated.upstreams?.strategy, 'strict')
  assert.deepStrictEqual(generated.upstreams?.groups?.default, ['https://dns.google/dns-query', 'tcp-tls:1.1.1.1:853'])
  assert.deepStrictEqual(generated.upstreams?.groups?.['192.168.0.0/24'], ['https://dns.google/dns-query'])
  assert.deepStrictEqual(generated.upstreams?.groups?.['192.168.0.5'], ['tcp-tls:1.1.1.1:853', 'https://dns.google/dns-query'])
  assert.deepStrictEqual(generated.upstreams?.groups?.['192.168.0.10'], ['https://doh-only.example/dns-query'])
  assert(!generated.upstreams?.groups?.['https://unused.example/dns-query'], 'unused routing DoH must not create an upstream group')
  assert.deepStrictEqual(generated.conditional?.mapping, {
    'fritz.box': '192.168.178.1',
    '168.192.in-addr.arpa': '192.168.178.1,tcp-tls:dns.example:853',
  }, 'conditional domain rules should be written as comma-separated Blocky mapping values')
  assert.deepStrictEqual(generated.bootstrapDns, custom.bootstrapDns)
  assert.strictEqual(generated.statistics?.enable, false, 'custom statistics toggle should override static config')

  const duplicateErrors = validateCustomConfig({
    ...custom,
    conditionalUpstreams: [
      { domain: 'fritz.box', upstreams: ['192.168.178.1'] },
      { domain: 'fritz.box', upstreams: ['192.168.178.2'] },
    ],
  })
  assert(duplicateErrors.some((error) => error.includes('Duplicate conditional domain rule: "fritz.box"')), 'duplicate conditional domains should be rejected')
  assert.deepStrictEqual(
    validateCustomConfig(custom).filter((error) => error.includes('Domain rule') || error.includes('conditional')),
    [],
    'valid domain rules should pass cross-field validation',
  )

  const unregisteredErrors = validateCustomConfig({
    ...custom,
    conditionalUpstreams: [{ domain: 'nas.lan', upstreams: ['https://not-registered.example/dns-query'] }],
  })
  assert(unregisteredErrors.some((error) => error.includes('unknown routing-only resolver "https://not-registered.example/dns-query"')), 'domain rules must reference registered routing-only resolvers')
  assert.throws(() => ConditionalUpstreamsSchema.parse([
    { domain: 'fritz.box', upstreams: ['192.168.178.1', '192.168.178.2', '192.168.178.3', '192.168.178.4'] },
  ]), 'a domain rule should accept at most 3 resolvers')

  const inheritedPath = generateBlockyConfig({ ...custom, statisticsEnabled: undefined }, tempDir)
  const inherited = yaml.load(fs.readFileSync(inheritedPath, 'utf8').replace(/^#.*\n/gm, '')) as {
    statistics?: { enable?: boolean }
  }
  assert.strictEqual(inherited.statistics?.enable, true, 'unset statistics override should preserve static config')

  fs.rmSync(tempDir, { recursive: true, force: true })
  console.log('generateService smoke test: ALL PASSED')
}

main()
