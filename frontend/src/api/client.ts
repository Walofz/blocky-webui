import axios from 'axios'

export const AUTH_REQUIRED_EVENT = 'blocky-auth-required'

const api = axios.create({
  baseURL: '/api',
  headers: { 'Content-Type': 'application/json' },
})

api.interceptors.response.use(undefined, (error) => {
  // Login failures are 401 too, but they are handled by the sign-in form, not as an expired session.
  const isAuthEndpoint = axios.isAxiosError(error) && (error.config?.url ?? '').startsWith('/auth/')
  if (axios.isAxiosError(error) && error.response?.status === 401 && !isAuthEndpoint && typeof window !== 'undefined') {
    window.dispatchEvent(new Event(AUTH_REQUIRED_EVENT))
  }
  return Promise.reject(error)
})

// ─── Types ────────────────────────────────────────────────────────────────────

export interface AdsProfile {
  name: string
  blocklists: string[]
  allowlists: string[]
}

export interface Group {
  name: string
  adsProfiles: string[]
  clients: string[]
}

export type ClientNames = Record<string, string>

export type DnsRecord =
  | { type: 'A'; domain: string; address: string }
  | { type: 'AAAA'; domain: string; address: string }
  | { type: 'CNAME'; domain: string; target: string }

export interface DnsLookupResult {
  domain: string
  recordType: 'A' | 'AAAA' | 'CNAME'
  server: string
  latencyMs: number
  ok: boolean
  answers: string[]
  error?: string
  code?: string
}

export interface LogEntry {
  id: string
  timestamp: string
  clientIP: string
  clientName?: string
  domain: string
  upstream?: string
  resolvedIP?: string
  status: string
  recordType?: string
  action: 'allow' | 'block'
  responseTime?: number
  adsProfile?: string
}

export interface DashboardData {
  stats: {
    totalQueries: number
    blocked: number
    allowed: number
    blockRate: number
  }
  topBlockedDomains: Array<{ domain: string; count: number }>
  topClients: Array<{ ip: string; name?: string; count: number }>
  timelines: {
    '1h': Array<{ time: string; blocked: number; allowed: number }>
    '24h': Array<{ time: string; blocked: number; allowed: number }>
    '7d': Array<{ time: string; blocked: number; allowed: number }>
  }
  groupsHealth: Array<{
    name: string
    adsProfile: string
    clientCount: number
    profile?: AdsProfile
  }>
  system: {
    up: boolean
    lastReloadAt: string | null
    lastReloadStatus: string
    configVersion: number
  }
  configSummary: {
    adsProfileCount: number
    groupCount: number
    dnsRecordCount: number
  }
}

export interface SavedListFile {
  name: string
  path: string
  updatedAt: string
}

export interface SaveListFilePayload {
  fileName: string
  content: string
}

export interface SaveListFileResponse {
  name: string
  path: string
  lines: number
}

export interface SavedListFileDetail {
  name: string
  path: string
  content: string
}

export interface ConfigImportResult {
  imported: boolean
  reload: {
    ok: boolean
    method?: string
    status?: number
    error?: string
    restart?: {
      ok: boolean
      status?: number
      error?: string
    }
  }
}

export interface ConfigHistoryEntry {
  id: string
  createdAt: string
  size: number
}

export interface UpstreamHealth {
  upstream: string
  checkedAt: string
  ok: boolean
  detail: string
  latencyMs: number
}

export interface BootstrapDnsEntry {
  upstream?: string
  ips?: string[]
  resolvFile?: string
}

export interface UpstreamRoute {
  client: string
  upstreams: string[]
}

export interface ConditionalUpstream {
  domain: string
  upstreams: string[]
}

export type UpstreamStrategy = 'parallel_best' | 'random' | 'strict'

export interface ClientDoHResolver {
  upstream: string
  alias: string
}

export type UpstreamAliases = Record<string, string>

export interface ListUpdateSchedule {
  enabled: boolean
  cronExpression: string
}

export interface ListUpdateStatus {
  schedule: ListUpdateSchedule
  running: boolean
  lastRunAt: string | null
  lastResult: { ok: boolean; message: string } | null
  nextRunAt: string | null
}

export interface ListGroupCounts {
  denylist: Record<string, number>
  allowlist: Record<string, number>
}

export interface ListCountsResponse {
  available: boolean
  message?: string
  lists: ListGroupCounts
}

export interface ListStatisticsSettings {
  enabled: boolean
  managed: boolean
  reload?: { ok: boolean; message: string }
}

export interface BlockyVersionInfo {
  currentVersion: string | null
  currentVersionSource: 'env' | 'blocky' | 'docker' | null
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

export interface BlockyUpdateResult {
  ok: boolean
  updated: boolean
  message: string
  image?: string
  containerId?: string
  previousContainerId?: string
  rolledBack?: boolean
}

export interface AuthSession {
  authEnabled: boolean
  username?: string
}

// ─── Auth ─────────────────────────────────────────────────────────────────────

export const authApi = {
  session: () => api.get<AuthSession>('/auth/session').then((r) => r.data),
  login: (username: string, password: string) =>
    api.post<AuthSession>('/auth/login', { username, password }).then((r) => r.data),
  logout: () => api.post<{ ok: boolean }>('/auth/logout').then((r) => r.data),
}

// ─── Ads Profiles ─────────────────────────────────────────────────────────────

export const adsProfilesApi = {
  list: () => api.get<AdsProfile[]>('/ads-profiles').then((r) => r.data),
  get: (name: string) => api.get<AdsProfile>(`/ads-profiles/${name}`).then((r) => r.data),
  create: (p: AdsProfile) => api.post<{ profile: AdsProfile }>('/ads-profiles', p).then((r) => r.data),
  update: (name: string, p: AdsProfile) =>
    api.put<{ profile: AdsProfile }>(`/ads-profiles/${name}`, p).then((r) => r.data),
  delete: (name: string) => api.delete(`/ads-profiles/${name}`).then((r) => r.data),
}

// ─── Groups ───────────────────────────────────────────────────────────────────

export const groupsApi = {
  list: () => api.get<Group[]>('/groups').then((r) => r.data),
  get: (name: string) => api.get<Group>(`/groups/${name}`).then((r) => r.data),
  create: (g: Group) => api.post<{ group: Group }>('/groups', g).then((r) => r.data),
  update: (name: string, g: Group) =>
    api.put<{ group: Group }>(`/groups/${name}`, g).then((r) => r.data),
  delete: (name: string) => api.delete(`/groups/${name}`).then((r) => r.data),
}

export const clientsApi = {
  list: () => api.get<ClientNames>('/clients').then((r) => r.data),
  saveNames: (clientNames: ClientNames) => api.put<ClientNames>('/clients', { clientNames }).then((r) => r.data),
}

// ─── DNS ──────────────────────────────────────────────────────────────────────

export const dnsApi = {
  list: (params?: { type?: string; domain?: string }) =>
    api.get<DnsRecord[]>('/dns', { params }).then((r) => r.data),
  create: (r: DnsRecord) => api.post<{ record: DnsRecord }>('/dns', r).then((res) => res.data),
  update: (type: string, domain: string, r: DnsRecord) =>
    api.put<{ record: DnsRecord }>(`/dns/${type}/${domain}`, r).then((res) => res.data),
  delete: (type: string, domain: string) =>
    api.delete(`/dns/${type}/${encodeURIComponent(domain)}`).then((r) => r.data),
  quickAllowlist: (domain: string, profileName: string) =>
    api.post<{ ok: boolean; domain: string; profileName: string; alreadyAllowed: boolean; reload?: ConfigImportResult['reload'] }>(
      '/dns/quick-allowlist', { domain, profileName }
    ).then((r) => r.data),
  lookup: (domain: string, recordType: DnsLookupResult['recordType']) =>
    api.post<DnsLookupResult>('/dns/lookup', { domain, recordType }).then((r) => r.data),
}

// ─── Logs ─────────────────────────────────────────────────────────────────────

export const logsApi = {
  list: (params?: {
    domain?: string
    clientIP?: string
    status?: string
    recordType?: string
    action?: string
    startTime?: string
    endTime?: string
    limit?: number
    offset?: number
  }) =>
    api.get<LogEntry[]>('/logs', { params }).then((r) => r.data),
  clear: (clearFiles = false) =>
    api.delete<{ cleared: boolean; removedBuffer: number; removedFiles: number }>('/logs', {
      params: { files: clearFiles ? 'true' : 'false' },
    }).then((r) => r.data),
  getUpstreamConfig: () => api.get<{
    upstreams: string[]
    upstreamStrategy?: UpstreamStrategy
    clientDoHResolvers: ClientDoHResolver[]
    upstreamRoutes: UpstreamRoute[]
    conditionalUpstreams?: ConditionalUpstream[]
    upstreamAliases: UpstreamAliases
    bootstrapDns: BootstrapDnsEntry[]
  }>('/logs/upstreams').then((r) => r.data),
  checkUpstreamHealth: () => api.get<UpstreamHealth[]>('/logs/upstreams/health').then((r) => r.data),
  saveUpstreams: (upstreams: string[], upstreamAliases: UpstreamAliases, bootstrapDns: BootstrapDnsEntry[], upstreamRoutes: UpstreamRoute[], clientDoHResolvers: ClientDoHResolver[], upstreamStrategy?: UpstreamStrategy, conditionalUpstreams?: ConditionalUpstream[]) =>
    api.put<{
      upstreams: string[]
      upstreamStrategy?: UpstreamStrategy
      clientDoHResolvers: ClientDoHResolver[]
      upstreamRoutes: UpstreamRoute[]
      conditionalUpstreams?: ConditionalUpstream[]
      upstreamAliases: UpstreamAliases
      bootstrapDns: BootstrapDnsEntry[]
      reload: { ok: boolean; message: string }
    }>('/logs/upstreams', { upstreams, clientDoHResolvers, upstreamRoutes, conditionalUpstreams, upstreamAliases, bootstrapDns, upstreamStrategy }).then((r) => r.data),
}

// ─── List Files ───────────────────────────────────────────────────────────────

export const listFilesApi = {
  list: () => api.get<SavedListFile[]>('/list-files').then((r) => r.data),
  get: (name: string) => api.get<SavedListFileDetail>(`/list-files/${encodeURIComponent(name)}`).then((r) => r.data),
  save: (payload: SaveListFilePayload) =>
    api.post<SaveListFileResponse>('/list-files', payload).then((r) => r.data),
}

export const listUpdatesApi = {
  getStatus: () => api.get<ListUpdateStatus>('/list-updates/schedule').then((r) => r.data),
  getCounts: () => api.get<ListCountsResponse>('/list-updates/counts').then((r) => r.data),
  getStatisticsSettings: () => api.get<ListStatisticsSettings>('/list-updates/statistics').then((r) => r.data),
  setStatisticsEnabled: (enabled: boolean) =>
    api.put<ListStatisticsSettings>('/list-updates/statistics', { enabled }).then((r) => r.data),
  saveSchedule: (schedule: ListUpdateSchedule) =>
    api.put<ListUpdateStatus>('/list-updates/schedule', { schedule }).then((r) => r.data),
  refreshNow: () => api.post<ListUpdateStatus & { ok: boolean; message: string; refreshedAt: string }>('/list-updates/refresh').then((r) => r.data),
}

// ─── Config Import/Export ────────────────────────────────────────────────────

export const configApi = {
  exportYaml: () => api.get<string>('/config/export', { responseType: 'text' }).then((r) => r.data),
  importYaml: (content: string) =>
    api.post<ConfigImportResult>('/config/import', { content }).then((r) => r.data),
  history: () => api.get<ConfigHistoryEntry[]>('/config/history').then((r) => r.data),
  restore: (id: string) => api.post<{ restored: string }>('/config/history/' + encodeURIComponent(id) + '/restore').then((r) => r.data),
}

// ─── Dashboard ────────────────────────────────────────────────────────────────

export const dashboardApi = {
  get: () => api.get<DashboardData>('/dashboard').then((r) => r.data),
}

// ─── Version ──────────────────────────────────────────────────────────────────

export const blockyVersionApi = {
  get: (refresh = false) =>
    api.get<BlockyVersionInfo>('/version', { params: refresh ? { refresh: 'true' } : undefined }).then((r) => r.data),
  update: () => api.post<BlockyUpdateResult>('/version/update').then((r) => r.data),
}

export default api
