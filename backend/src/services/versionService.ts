import axios from 'axios'
import fs from 'fs'

const DOCKER_SOCK = process.env.DOCKER_SOCK ?? '/var/run/docker.sock'
const BLOCKY_CONTAINER = process.env.BLOCKY_CONTAINER ?? 'blocky'
const GITHUB_REPO = process.env.BLOCKY_GITHUB_REPO ?? '0xERR0R/blocky'
const GITHUB_API_BASE = 'https://api.github.com'
const RELEASE_CACHE_TTL_MS = 30 * 60 * 1000
const UPDATE_COMMAND = 'docker compose pull blocky && docker compose up -d blocky'

export type VersionSource = 'env' | 'blocky' | 'docker'

export interface BlockyRelease {
  version: string
  name: string
  url: string
  publishedAt: string | null
}

export interface BlockyVersionInfo {
  currentVersion: string | null
  currentVersionSource: VersionSource | null
  currentVersionError: string | null
  latestVersion: string | null
  latestReleaseName: string | null
  releaseUrl: string | null
  publishedAt: string | null
  updateAvailable: boolean | null
  checkedAt: string
  cached: boolean
  latestReleaseError: string | null
  updateCommand: string
}

interface ReleaseCache {
  release: BlockyRelease
  fetchedAt: number
}

interface GithubReleaseResponse {
  tag_name?: string
  name?: string | null
  html_url?: string
  published_at?: string | null
}

interface DockerInspectResponse {
  Image?: string
  Config?: {
    Image?: string
    Labels?: Record<string, string | null>
  }
}

interface DockerImageInspectResponse {
  Config?: {
    Labels?: Record<string, string | null>
  }
}

let releaseCache: ReleaseCache | null = null

export function normalizeVersion(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return trimmed
  return /^\d/.test(trimmed) ? `v${trimmed}` : trimmed
}

export function parseBlockyVersionFromHtml(html: string): string | null {
  const match = /\bVersion\s+v?([0-9][^\s<]*)/i.exec(html)
  if (!match) return null
  return normalizeVersion(match[1])
}

export function compareVersions(a: string, b: string): number | null {
  const parse = (value: string) => {
    const match = /^v?(\d+)\.(\d+)\.(\d+)/i.exec(value.trim())
    return match ? [Number(match[1]), Number(match[2]), Number(match[3])] as const : null
  }
  const left = parse(a)
  const right = parse(b)
  if (!left || !right) return null
  for (let i = 0; i < 3; i += 1) {
    if (left[i] !== right[i]) return left[i] > right[i] ? 1 : -1
  }
  return 0
}

export function isUpdateAvailable(currentVersion: string | null, latestVersion: string | null): boolean | null {
  if (!currentVersion || !latestVersion) return null
  const comparison = compareVersions(currentVersion, latestVersion)
  return comparison === null ? null : comparison < 0
}

function dockerSockAvailable(): boolean {
  try {
    return fs.statSync(DOCKER_SOCK).isSocket()
  } catch {
    return false
  }
}

function versionFromLabels(labels?: Record<string, string | null>): string | null {
  const value = labels?.['org.opencontainers.image.version']
  if (!value) return null
  const trimmed = value.trim()
  if (!trimmed || /\$|\s/.test(trimmed)) return null
  return normalizeVersion(trimmed)
}

async function getVersionFromBlockyHttp(): Promise<string | null> {
  if (!process.env.BLOCKY_URL) return null
  const baseUrl = process.env.BLOCKY_URL.replace(/\/+$/, '')
  try {
    const response = await axios.get<string>(`${baseUrl}/`, {
      timeout: 5000,
      responseType: 'text',
      headers: { Accept: 'text/html' },
    })
    return typeof response.data === 'string' ? parseBlockyVersionFromHtml(response.data) : null
  } catch {
    return null
  }
}

async function getVersionFromDocker(): Promise<string | null> {
  if (!dockerSockAvailable()) return null
  try {
    const container = await axios.get<DockerInspectResponse>(
      `http://localhost/containers/${encodeURIComponent(BLOCKY_CONTAINER)}/json`,
      { socketPath: DOCKER_SOCK, timeout: 3000 },
    )
    const fromContainer = versionFromLabels(container.data?.Config?.Labels)
    if (fromContainer) return fromContainer

    const imageId = container.data?.Image
    if (imageId) {
      const image = await axios.get<DockerImageInspectResponse>(
        `http://localhost/images/${encodeURIComponent(imageId)}/json`,
        { socketPath: DOCKER_SOCK, timeout: 3000 },
      )
      const fromImage = versionFromLabels(image.data?.Config?.Labels)
      if (fromImage) return fromImage
    }

    const imageRef = container.data?.Config?.Image ?? ''
    const tag = imageRef.includes(':') ? imageRef.slice(imageRef.lastIndexOf(':') + 1) : ''
    if (/^v?\d+\.\d+\.\d+/.test(tag)) return normalizeVersion(tag)
  } catch {
    return null
  }
  return null
}

async function detectCurrentVersion(): Promise<{
  version: string | null
  source: VersionSource | null
  error: string | null
}> {
  const envVersion = process.env.BLOCKY_VERSION?.trim()
  if (envVersion) {
    return { version: normalizeVersion(envVersion), source: 'env', error: null }
  }

  const fromBlocky = await getVersionFromBlockyHttp()
  if (fromBlocky) {
    return { version: fromBlocky, source: 'blocky', error: null }
  }

  const fromDocker = await getVersionFromDocker()
  if (fromDocker) {
    return { version: fromDocker, source: 'docker', error: null }
  }

  return {
    version: null,
    source: null,
    error: process.env.BLOCKY_URL
      ? 'Unable to detect the running Blocky version from its HTTP page or Docker image'
      : 'BLOCKY_URL is not configured and the Blocky container could not be inspected',
  }
}

function githubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'blocky-webui',
    'X-GitHub-Api-Version': '2022-11-28',
  }
  const token = process.env.GITHUB_TOKEN?.trim()
  if (token) headers.Authorization = `Bearer ${token}`
  return headers
}

function formatGithubError(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const status = err.response?.status
    if (status === 403 || status === 429) {
      return 'GitHub API rate limit reached. Try again later or configure GITHUB_TOKEN.'
    }
    if (status) return `GitHub release check failed (HTTP ${status})`
  }
  return `GitHub release check failed: ${err instanceof Error ? err.message : String(err)}`
}

async function fetchLatestRelease(): Promise<BlockyRelease> {
  const response = await axios.get<GithubReleaseResponse>(
    `${GITHUB_API_BASE}/repos/${GITHUB_REPO}/releases/latest`,
    { timeout: 8000, headers: githubHeaders() },
  )
  const tag = response.data?.tag_name
  if (!tag) throw new Error('GitHub release response did not include a tag name')
  const version = normalizeVersion(tag)
  return {
    version,
    name: response.data.name?.trim() || version,
    url: response.data.html_url ?? `https://github.com/${GITHUB_REPO}/releases/tag/${encodeURIComponent(tag)}`,
    publishedAt: response.data.published_at ?? null,
  }
}

async function getLatestRelease(forceRefresh: boolean): Promise<{
  release: BlockyRelease | null
  cached: boolean
  error: string | null
}> {
  const now = Date.now()
  if (!forceRefresh && releaseCache && now - releaseCache.fetchedAt < RELEASE_CACHE_TTL_MS) {
    return { release: releaseCache.release, cached: true, error: null }
  }

  try {
    const release = await fetchLatestRelease()
    releaseCache = { release, fetchedAt: now }
    return { release, cached: false, error: null }
  } catch (err) {
    const message = formatGithubError(err)
    if (releaseCache) {
      return { release: releaseCache.release, cached: true, error: message }
    }
    return { release: null, cached: false, error: message }
  }
}

export async function getBlockyVersionInfo(forceRefresh = false): Promise<BlockyVersionInfo> {
  const [current, latest] = await Promise.all([detectCurrentVersion(), getLatestRelease(forceRefresh)])
  return {
    currentVersion: current.version,
    currentVersionSource: current.source,
    currentVersionError: current.error,
    latestVersion: latest.release?.version ?? null,
    latestReleaseName: latest.release?.name ?? null,
    releaseUrl: latest.release?.url ?? null,
    publishedAt: latest.release?.publishedAt ?? null,
    updateAvailable: isUpdateAvailable(current.version, latest.release?.version ?? null),
    checkedAt: new Date().toISOString(),
    cached: latest.cached,
    latestReleaseError: latest.error,
    updateCommand: UPDATE_COMMAND,
  }
}
