import assert from 'assert'
import {
  buildContainerCreatePayload,
  DockerContainerInspect,
  splitImageRef,
} from '../blockyUpdateService'

assert.deepStrictEqual(splitImageRef('spx01/blocky:latest'), { repo: 'spx01/blocky', tag: 'latest' })
assert.deepStrictEqual(splitImageRef('spx01/blocky'), { repo: 'spx01/blocky', tag: 'latest' })
assert.deepStrictEqual(splitImageRef('localhost:5000/team/blocky:v0.38.0'), {
  repo: 'localhost:5000/team/blocky',
  tag: 'v0.38.0',
})
assert.deepStrictEqual(splitImageRef('spx01/blocky@sha256:abcdef'), {
  repo: 'spx01/blocky@sha256:abcdef',
  tag: null,
})

const hostContainer: DockerContainerInspect = {
  Id: 'abcdef1234567890abcdef',
  Name: '/blocky',
  Config: {
    Image: 'spx01/blocky:latest',
    Hostname: 'abcdef123456',
    Domainname: '',
    MacAddress: '02:42:ac:11:00:02',
    Cmd: ['--config', '/app/config/config.generated.yaml'],
  },
  HostConfig: {
    NetworkMode: 'host',
    RestartPolicy: { Name: 'unless-stopped' },
    Binds: ['/srv/blocky/config:/app/config:rw'],
  },
  NetworkSettings: { Networks: { host: {} } },
}

const hostPayload = buildContainerCreatePayload(hostContainer, 'blocky', 'spx01/blocky:latest')
assert.strictEqual(hostPayload.Image, 'spx01/blocky:latest')
assert.deepStrictEqual(hostPayload.Cmd, ['--config', '/app/config/config.generated.yaml'])
assert.strictEqual(hostPayload.Hostname, undefined)
assert.strictEqual(hostPayload.Domainname, undefined)
assert.strictEqual(hostPayload.MacAddress, undefined)
assert.strictEqual(hostPayload.NetworkingConfig, undefined)
assert.deepStrictEqual(hostPayload.HostConfig, hostContainer.HostConfig)

const bridgeContainer: DockerContainerInspect = {
  Id: '1234567890abcdefabcdef',
  Name: '/blocky',
  Config: { Image: 'spx01/blocky:latest', Hostname: 'blocky' },
  HostConfig: { NetworkMode: 'blocky_default' },
  NetworkSettings: {
    Networks: {
      blocky_default: { Aliases: ['blocky', '1234567890ab', 'dns'] },
    },
  },
}
const bridgePayload = buildContainerCreatePayload(bridgeContainer, 'blocky', 'spx01/blocky:new')
assert.strictEqual(bridgePayload.Hostname, 'blocky')
assert.deepStrictEqual(bridgePayload.NetworkingConfig, {
  EndpointsConfig: { blocky_default: { Aliases: ['blocky', 'dns'] } },
})

console.log('blockyUpdateService smoke test: ALL PASSED')
