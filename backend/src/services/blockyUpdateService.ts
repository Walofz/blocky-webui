import axios, { AxiosRequestConfig } from 'axios'
import fs from 'fs'

const DOCKER_SOCK = process.env.DOCKER_SOCK ?? '/var/run/docker.sock'
const BLOCKY_CONTAINER = process.env.BLOCKY_CONTAINER ?? 'blocky'
const PULL_TIMEOUT_MS = 5 * 60 * 1000
const START_VERIFY_DELAY_MS = 3000

export interface DockerContainerInspect {
  Id: string
  Name: string
  Image?: string
  Config?: {
    Image?: string
    Hostname?: string
    Domainname?: string
    MacAddress?: string
    [key: string]: unknown
  }
  HostConfig?: Record<string, unknown>
  NetworkSettings?: {
    Networks?: Record<string, { Aliases?: string[] | null }>
  }
  State?: {
    Running?: boolean
    Status?: string
  }
}

export interface BlockyUpdateResult {
  ok: boolean
  updated: boolean
  message: string
  image?: string
  containerId?: string
  previousContainerId?: string
  rolledBack?: boolean
}

interface DockerCreateResponse {
  Id?: string
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function dockerSockAvailable(): boolean {
  try {
    return fs.statSync(DOCKER_SOCK).isSocket()
  } catch {
    return false
  }
}

export function splitImageRef(imageRef: string): { repo: string; tag: string | null } {
  const trimmed = imageRef.trim()
  if (trimmed.includes('@')) return { repo: trimmed, tag: null }
  const lastSlash = trimmed.lastIndexOf('/')
  const lastColon = trimmed.lastIndexOf(':')
  if (lastColon > lastSlash) {
    return { repo: trimmed.slice(0, lastColon), tag: trimmed.slice(lastColon + 1) }
  }
  return { repo: trimmed, tag: 'latest' }
}

export function buildContainerCreatePayload(
  container: DockerContainerInspect,
  containerName: string,
  imageRef: string,
): Record<string, unknown> {
  const config: Record<string, unknown> = {
    ...(container.Config ?? {}),
    Image: imageRef,
  }
  const hostConfig = container.HostConfig ?? {}
  const networkMode = typeof hostConfig.NetworkMode === 'string' ? hostConfig.NetworkMode : undefined
  if (networkMode === 'host') {
    delete config.Hostname
    delete config.Domainname
    delete config.MacAddress
  }

  const endpointsConfig: Record<string, { Aliases?: string[] }> = {}
  for (const [networkName, network] of Object.entries(container.NetworkSettings?.Networks ?? {})) {
    if (networkName === 'host' || networkName === 'bridge') continue
    const aliases = (network.Aliases ?? []).filter(
      (alias) => alias && alias !== container.Id.slice(0, 12) && !/^[0-9a-f]{12}$/.test(alias),
    )
    endpointsConfig[networkName] = { Aliases: Array.from(new Set([containerName, ...aliases])) }
  }

  const payload: Record<string, unknown> = {
    ...config,
    HostConfig: hostConfig,
  }
  if (Object.keys(endpointsConfig).length > 0) {
    payload.NetworkingConfig = { EndpointsConfig: endpointsConfig }
  }
  return payload
}

function dockerGet<T>(path: string, timeout = 5000): Promise<T> {
  return axios
    .get<T>(`http://localhost${path}`, { socketPath: DOCKER_SOCK, timeout })
    .then((response) => response.data)
}

function dockerPost<T = unknown>(
  path: string,
  data: unknown = null,
  options: { timeout?: number; acceptStatuses?: boolean; responseType?: AxiosRequestConfig['responseType'] } = {},
): Promise<T> {
  const config: AxiosRequestConfig = {
    socketPath: DOCKER_SOCK,
    timeout: options.timeout ?? 10000,
  }
  if (options.acceptStatuses) {
    config.validateStatus = (status) => status >= 200 && status < 400
  }
  if (options.responseType) {
    config.responseType = options.responseType
  }
  return axios.post<T>(`http://localhost${path}`, data, config).then((response) => response.data)
}

function dockerDelete(path: string, timeout = 15000): Promise<void> {
  return axios
    .delete(`http://localhost${path}`, {
      socketPath: DOCKER_SOCK,
      timeout,
      validateStatus: (status) => status >= 200 && status < 400,
    })
    .then(() => undefined)
}

function formatDockerError(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data
    if (typeof data === 'string' && data.trim()) {
      try {
        const parsed = JSON.parse(data) as { message?: string; error?: string }
        if (parsed.message || parsed.error) return parsed.message ?? parsed.error ?? err.message
      } catch {
        return data.trim()
      }
      return data.trim()
    }
    if (data && typeof data === 'object') {
      const parsed = data as { message?: string; error?: string }
      if (parsed.message || parsed.error) return parsed.message ?? parsed.error ?? err.message
    }
  }
  return err instanceof Error ? err.message : String(err)
}

async function inspectContainer(idOrName: string): Promise<DockerContainerInspect> {
  return dockerGet<DockerContainerInspect>(`/containers/${encodeURIComponent(idOrName)}/json`)
}

async function pullImage(imageRef: string): Promise<void> {
  const { repo, tag } = splitImageRef(imageRef)
  const params = new URLSearchParams({ fromImage: repo })
  if (tag) params.set('tag', tag)
  const output = await dockerPost<string>(`/images/create?${params.toString()}`, null, {
    timeout: PULL_TIMEOUT_MS,
    responseType: 'text',
  })
  if (typeof output !== 'string') return
  for (const line of output.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    let event: { error?: string; errorDetail?: { message?: string } }
    try {
      event = JSON.parse(trimmed) as { error?: string; errorDetail?: { message?: string } }
    } catch {
      continue
    }
    const message = event.errorDetail?.message ?? event.error
    if (message) throw new Error(message)
  }
}

async function rollbackUpdate(
  backupContainerId: string,
  originalName: string,
  failedNewContainerId?: string,
): Promise<{ restored: boolean; error?: string }> {
  const errors: string[] = []
  if (failedNewContainerId) {
    try {
      await dockerDelete(`/containers/${encodeURIComponent(failedNewContainerId)}?force=true`)
    } catch (err) {
      errors.push(`remove new container: ${formatDockerError(err)}`)
    }
  }
  try {
    await dockerPost(
      `/containers/${encodeURIComponent(backupContainerId)}/rename?name=${encodeURIComponent(originalName)}`,
      null,
      { timeout: 10000 },
    )
  } catch (err) {
    errors.push(`rename backup: ${formatDockerError(err)}`)
  }
  try {
    await dockerPost(`/containers/${encodeURIComponent(backupContainerId)}/start`, null, {
      timeout: 30000,
      acceptStatuses: true,
    })
  } catch (err) {
    errors.push(`start backup: ${formatDockerError(err)}`)
  }
  return errors.length > 0 ? { restored: false, error: errors.join('; ') } : { restored: true }
}

export async function updateBlockyContainer(): Promise<BlockyUpdateResult> {
  if (!dockerSockAvailable()) {
    return {
      ok: false,
      updated: false,
      message: 'Docker socket is unavailable; update Blocky manually on the host.',
    }
  }

  let container: DockerContainerInspect
  try {
    container = await inspectContainer(BLOCKY_CONTAINER)
  } catch (err) {
    return {
      ok: false,
      updated: false,
      message: `Could not inspect the Blocky container: ${formatDockerError(err)}`,
    }
  }

  const imageRef = container.Config?.Image
  if (!imageRef) {
    return {
      ok: false,
      updated: false,
      message: 'The Blocky container does not expose an image reference.',
    }
  }

  const originalName = container.Name.replace(/^\//, '') || BLOCKY_CONTAINER

  try {
    await pullImage(imageRef)
  } catch (err) {
    return {
      ok: false,
      updated: false,
      image: imageRef,
      message: `Failed to pull ${imageRef}: ${formatDockerError(err)}`,
    }
  }

  try {
    await dockerPost(`/containers/${encodeURIComponent(container.Id)}/stop?t=10`, null, {
      timeout: 20000,
      acceptStatuses: true,
    })
  } catch (err) {
    return {
      ok: false,
      updated: false,
      image: imageRef,
      message: `Failed to stop the Blocky container: ${formatDockerError(err)}`,
    }
  }

  const backupName = `${originalName}-update-backup-${Date.now()}`
  try {
    await dockerPost(
      `/containers/${encodeURIComponent(container.Id)}/rename?name=${encodeURIComponent(backupName)}`,
      null,
      { timeout: 10000 },
    )
  } catch (err) {
    try {
      await dockerPost(`/containers/${encodeURIComponent(container.Id)}/start`, null, {
        timeout: 30000,
        acceptStatuses: true,
      })
    } catch {
      // Best-effort restart of the original container.
    }
    return {
      ok: false,
      updated: false,
      image: imageRef,
      message: `Failed to prepare the Blocky container for update: ${formatDockerError(err)}`,
    }
  }

  let newContainerId: string | undefined
  try {
    const payload = buildContainerCreatePayload(container, originalName, imageRef)
    const created = await dockerPost<DockerCreateResponse>(
      `/containers/create?name=${encodeURIComponent(originalName)}`,
      payload,
      { timeout: 30000 },
    )
    newContainerId = created?.Id
    if (!newContainerId) throw new Error('Docker did not return the new container ID')
    await dockerPost(`/containers/${encodeURIComponent(newContainerId)}/start`, null, { timeout: 30000 })
    await sleep(START_VERIFY_DELAY_MS)
    const updated = await inspectContainer(newContainerId)
    if (!updated.State?.Running) {
      throw new Error(`new container is not running (status: ${updated.State?.Status ?? 'unknown'})`)
    }
  } catch (err) {
    const reason = formatDockerError(err)
    const rollback = await rollbackUpdate(container.Id, originalName, newContainerId)
    return {
      ok: false,
      updated: false,
      image: imageRef,
      rolledBack: rollback.restored,
      message: rollback.restored
        ? `Blocky update failed: ${reason}. Previous container restored.`
        : `Blocky update failed: ${reason}. Rollback failed: ${rollback.error ?? 'unknown error'}`,
    }
  }

  try {
    await dockerDelete(`/containers/${encodeURIComponent(container.Id)}?force=true`)
  } catch (err) {
    console.warn('[version] Blocky updated, but the backup container could not be removed:', formatDockerError(err))
  }

  return {
    ok: true,
    updated: true,
    image: imageRef,
    containerId: newContainerId,
    previousContainerId: container.Id,
    message: `Blocky updated using image ${imageRef}`,
  }
}
