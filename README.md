# Blocky WebUI

A management web interface for [Blocky](https://0xerr0r.github.io/blocky/) — a fast and lightweight DNS proxy with ad-blocking capabilities. Manage ads profiles, client groups, custom DNS records, and monitor realtime query logs, all from a clean React UI.

---

## Features

| Page | Description |
|------|-------------|
| **Dashboard** | Query stats, block rate, top blocked domains, top clients, timeline chart (1h/24h/7d), group health, system status, Blocky version / update check against GitHub releases |
| **Ads Profiles** | Named profiles mapping to Blocky definitions (URL/path/domain/regex/inline), selectable as blocklist or allowlist |
| **Groups** | Client groups mapped to one or more ads profiles (by client IP/range), with optional client labels |
| **Custom DNS** | Manage A, AAAA, CNAME records with validation (CNAME loop detection) and test DNS lookups against Blocky |
| **Realtime Logs** | SSE-streamed DNS query log with domain/client/group/action filters, quick allowlisting, and upstream health checks |
| **Reports** | Generate quick operational snapshots, filter by time window, preview/print PDF, and export report data as JSON/CSV/PDF (Thai/English), including per-upstream query share |
| **Config History** | Automatically retain the 50 latest pre-save snapshots and restore a previous `custom.yaml` |

---

## Stack

| Layer | Technology |
|-------|-----------|
| Backend | Node.js 20, TypeScript, Express 4, js-yaml, Zod |
| Frontend | React 18, TypeScript, Vite, Tailwind CSS 3, Recharts, nginx |
| Config | YAML files (`config/config.yaml`, `config/custom.yaml`) |
| Container | Docker + Docker Compose |

---

## Docker (Recommended)

### Architecture

```
┌─── Host network ────────────────────────────┐
│  [blocky]  port 53 (DNS) + 4000 (HTTP API)  │
│     ↑ reads config.generated.yaml           │
│     ↑ restarted by backend on config save   │
└─────────────────────────────────────────────┘
         ↑ host.docker.internal:4000
┌─── Bridge network ──────────────────────────┐
│  [backend]  :4000  shared ./config volume   │
│      ↕ writes custom.yaml + generated yaml  │
│  [frontend] :80    proxies /api + /events   │
└─────────────────────────────────────────────┘
        ↑ port 80 exposed to host
```

Blocky runs with `network_mode: host` so it binds port 53 and sees **real client IPs**. The WebUI backend and frontend run in a normal bridge network and reach Blocky's HTTP API via `host.docker.internal` (mapped automatically by the `extra_hosts: host-gateway` entry).

### Quick start

```bash
# 1. Clone the project
git clone https://github.com/Walofz/blocky-webui
cd blocky-webui

# 2. Generate the initial Blocky config from the sample custom.yaml
cd backend && npm install && npm run generate && cd ..

# 3. (Optional) configure environment
cp .env.example .env   # edit WEBUI_PORT if needed

# 4. Build and run everything
docker compose up -d --build
```

Open **http://localhost** in your browser.

> **First time?** The `npm run generate` step is needed once to create `config/config.generated.yaml` before Blocky starts. After that, the WebUI regenerates it automatically on every save.

### Environment variables (`.env`)

| Variable | Default | Description |
|----------|---------|-------------|
| `BLOCKY_URL` | `http://host.docker.internal:4000` | Blocky HTTP API — no change needed for this compose setup |
| `WEBUI_PORT` | `80` | Host port to expose the frontend on |
| `CORS_ORIGIN` | `http://localhost` | CORS origin for the backend |
| `WEBUI_USERNAME` | `admin` | Username for the sign-in form. Used together with `WEBUI_PASSWORD` |
| `WEBUI_PASSWORD` | *(unset)* | Password for the sign-in form. When set, the WebUI requires sign-in (see [Authentication](#authentication)) |
| `WEBUI_AUTH_TOKEN` | *(unset)* | Optional API token for scripts (`Authorization: Bearer`). Also used as the sign-in password if `WEBUI_PASSWORD` is unset |
| `GITHUB_TOKEN` | *(unset)* | Optional GitHub token used by the Blocky version check to avoid the GitHub API rate limit |

### Services

| Service | Network | Exposed ports |
|---------|---------|---------------|
| `blocky` | host | 53/UDP+TCP (DNS), 4000/TCP (HTTP API) |
| `backend` | bridge (internal) | — |
| `frontend` | bridge | `WEBUI_PORT` → 80 |

### Full save flow

```
UI save
  → POST /api/...
  → validate (Zod + cross-field)
  → write custom.yaml  (atomic)
  → generate config.generated.yaml  (auto, same process)
  → restart the `blocky` container via the Docker socket
  → Blocky starts with the new config
```

> Blocky has **no config-reload HTTP endpoint**, so the backend restarts the
> container through `/var/run/docker.sock` (mounted in `docker-compose.yml`).
> Without the socket, it falls back to `POST /api/lists/refresh` (blocklists
> only — other config changes then require a manual `docker compose restart blocky`).

---

## Prerequisites

- **Node.js 20.19+** (or Node.js 22.12+)
- npm 10+ (included with supported Node.js releases)

---

## Setup & Run

### 1. Install dependencies

```bash
# Backend
cd backend
npm install

# Frontend
cd ../frontend
npm install
```

### 2. Start the backend

```bash
cd backend
npm run dev
```

Backend runs at **http://localhost:4000**.

> In demo mode (no `BLOCKY_URL` set), the backend generates fake log entries every ~1 second so you can explore the UI without a live Blocky instance.

### 3. Start the frontend

```bash
cd frontend
npm run dev
```

Frontend runs at **http://localhost:3000** and proxies `/api` and `/events` to the backend.

### 4. Open the UI

Navigate to **http://localhost:3000** in your browser.

### 5. Run frontend tests

```bash
cd frontend
npm test
```

---

## Configuration Files

| File | Purpose |
|------|---------|
| `config/config.yaml` | **Static** Blocky server config. Edit manually; restart Blocky to apply. |
| `config/custom.yaml` | **UI-managed** config. Written atomically by the backend on each save. Do not edit while the WebUI is running. |

### Custom config location

The backend looks for config files relative to its working directory (`../config` by default). Override with the `CONFIG_DIR` environment variable:

```bash
CONFIG_DIR=/etc/blocky npm run dev
```

---

## Environment Variables (backend)

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `4000` | Backend HTTP port |
| `CONFIG_DIR` | `../config` | Directory containing `config.yaml` / `custom.yaml` |
| `BLOCKY_URL` | *(unset)* | Base URL of live Blocky HTTP API (e.g. `http://192.168.1.1:4000`). When unset, demo mode activates. |
| `BLOCKY_DNS_HOST` | Host from `BLOCKY_URL` | DNS host used by the Custom DNS lookup tool when it differs from the HTTP API host |
| `BLOCKY_DNS_PORT` | `53` | DNS listener port used by the Custom DNS lookup tool |
| `BLOCKY_CONTAINER` | `blocky` | Name of the Blocky Docker container to restart when config changes |
| `DOCKER_SOCK` | `/var/run/docker.sock` | Docker socket used to restart Blocky. If unavailable, falls back to `POST /api/lists/refresh`. |
| `LOG_DIR` | `$CONFIG_DIR/logs` | Directory where Blocky writes its CSV query log files (tailed for realtime logs) |
| `LOG_DB_PATH` | `$CONFIG_DIR/logs.sqlite` | SQLite database file used to persist DNS query logs for historical queries |
| `CORS_ORIGIN` | `http://localhost:3000` | Allowed CORS origin |
| `WEBUI_USERNAME` | `admin` | Sign-in username |
| `WEBUI_PASSWORD` | *(unset)* | Sign-in password. Enables the sign-in form when set |
| `AUTH_TOKEN` | *(unset)* | Optional API token accepted as `Authorization: Bearer` / `x-api-token` on `/api/*` and `/events/*`. Also used as the sign-in password if `WEBUI_PASSWORD` is unset |
| `BLOCKY_VERSION` | *(auto-detected)* | Optional version override for the Blocky update check. By default the backend reads the version from Blocky's HTTP page or the Docker image label. |
| `GITHUB_TOKEN` | *(unset)* | Optional GitHub token used to check the latest Blocky release without hitting the unauthenticated API rate limit |
| `BLOCKY_GITHUB_REPO` | `0xERR0R/blocky` | GitHub repository used for the latest Blocky release check |

---

## UI Notes

- Dark mode is available via the theme toggle in the sidebar and persists to `localStorage` (`blocky-ui-theme`).
- Font size (87.5%–137.5%) can be adjusted with the A-/A+ controls in the sidebar and persists to `localStorage` (`blocky-ui-font-size`).
- The Dashboard **Blocky DNS Version** card compares the running Blocky version with the latest GitHub release. Click **Check now** to refresh (results are cached for 30 minutes). When an update is available, **Update now** pulls the image and recreates the `blocky` container through the Docker socket while keeping its existing config, volumes, and network mode. If the new container fails to start, the previous container is restored automatically. Manual command `docker compose pull blocky && docker compose up -d blocky` is also shown as a fallback.
- Mobile view includes a top bar with menu + theme toggle for quick access.
- Report exports are available in the **Reports** page (JSON snapshot + CSV logs export + branded PDF summary), with range filters for last 1h/24h/7d/all loaded logs. Reports include an **Upstream usage** breakdown: query count and percentage per upstream for the selected range, using the resolver aliases from Upstream DNS; `CONDITIONAL` queries are matched to their domain routing rule and counted under that rule's resolver(s), while queries answered from cache or blocked (no upstream) are excluded from the percentage.
- PDF preview supports direct printing from the preview modal.
- PDF exports support Thai and English language selection.
- Reports screen labels also switch Thai/English from the same language selector for one-click consistency.
- Reports language selection is persisted in localStorage and restored on the next visit.
- Reports include quick analytics for top blocked record types and latency percentiles (p50/p95/p99) from the selected range.

### Blocklist Updates

Open **List Updates** from the sidebar to refresh Blocky's downloaded blocklists immediately or configure an automatic cron schedule. Schedules are saved in `custom.yaml` and restored when the backend starts. Cron expressions use five fields (`minute hour day-of-month month day-of-week`) in the backend server's local timezone; for example, `0 3 * * *` runs daily at 03:00 and `0 */6 * * *` runs every six hours. Scheduling is disabled by default. Set `BLOCKY_URL` to the Blocky HTTP API for manual and scheduled refreshes to work.

The page can show parsed denylist and allowlist entry counts per profile through Blocky's `/api/stats`. Enable **Blocky statistics** from the same page to apply this setting. Statistics include aggregate DNS query and client data, so they are opt-in. The setting is stored in `custom.yaml` and applied through the Blocky reload/restart flow.

### Upstream DNS (DoH / DoT)

Configure upstream resolvers on the dedicated **Upstream DNS** page in the sidebar. Add up to five resolvers, set a custom alias for each one, and select **Save settings** to update `custom.yaml`, regenerate `config.generated.yaml`, and apply the change through the configured Blocky reload/restart flow. The alias is shown in query logs instead of the full resolver URL; hover over it to see the endpoint.

Use **Routing-only resolvers** on the same page to maintain endpoints with aliases without adding them to the default resolver group. Any supported format works (plain DNS, DoT, or DoH), for example `1.1.1.1` or `https://family-dns.example/dns-query`. The catalog is stored separately in `config/routing-doh.yaml`. Then use **Client routing** to assign one of those endpoints, or a default resolver, to exact client IPs, CIDR subnets, comma-separated lists (for example `192.168.10.10,192.168.10.19,192.168.10.30`), or IPv4 ranges (`192.168.10.1-8` expands to `192.168.10.1` through `192.168.10.8`; a full range such as `192.168.10.1-192.168.10.8` is also accepted). Lists and ranges are expanded into individual client rules on add/save, with at most 128 client rules in total. Adding the same client again appends another resolver, so one client can use up to five resolvers. Only endpoints referenced by a client rule are written into `upstreams.groups`; unused routing-only endpoints are not added to the generated Blocky config. An exact IP rule overrides a matching subnet.

Use **Domain routing** on the same page to send queries for a domain, and all of its subdomains, to specific resolvers. Enter a domain such as `fritz.box` or a bare TLD/suffix such as `lan`, then select one to three resolvers from the **Routing-only resolvers** list. Only resolvers added there can be used; default resolvers cannot. Only one rule is allowed per domain. Rules are written to Blocky's `conditional.mapping`, and the domain must be a valid DNS name (a leading `*.` and a trailing dot are removed automatically). Domains without a rule keep using the default resolvers.

Use **Upstream strategy** to choose how Blocky picks among multiple resolvers in a group: `parallel_best` (race two, fastest wins), `random` (one random resolver per query), or `strict` (try resolvers in listed order — put the primary first and fallbacks after it). The strategy is global for every client group; leave it on "Inherit from config.yaml" to keep the static setting.

Supported upstream formats include:

| Protocol | Example |
|----------|---------|
| DoH | `https://cloudflare-dns.com/dns-query` |
| DoT | `tcp-tls:1.1.1.1:853` or `tcp-tls:dns.google:853` |
| Plain DNS | `1.1.1.1`, `udp:1.1.1.1`, or `tcp+udp:1.1.1.1:53` |

For DoH/DoT resolvers that use a hostname, configure **Bootstrap DNS** on the same page to resolve that hostname without relying on the system resolver. Add a bootstrap `upstream` and at least one comma-separated `ips` value, for example:

```yaml
bootstrapDns:
   - upstream: tcp-tls:dns.google:853
      ips:
         - 8.8.8.8
         - 8.8.4.4
```

Alternatively, add a `resolvFile` path, such as `/etc/resolv.conf`, instead of an upstream. `resolvFile` cannot be combined with `upstream` or `ips`. The **Check health** action checks whether the resolver endpoint can be reached (including TLS for DoH/DoT); it does not send a DNS query.

### Authentication

Set `WEBUI_PASSWORD` (and optionally `WEBUI_USERNAME`, default `admin`) in the project `.env` file when using Docker Compose. When set, the WebUI shows a sign-in form, like AdGuard Home:

- A successful sign-in sets an `HttpOnly` session cookie (`blocky_session`, `SameSite=Lax`, valid for 24 hours). The browser sends it automatically with API and SSE requests.
- Sessions are kept in memory, so restarting the backend signs everyone out.
- Use **Sign out** at the bottom of the sidebar to end the session.
- After 10 failed sign-in attempts from the same client IP within 15 minutes, further attempts are rejected with HTTP 429 for the rest of that window.

Scripts can still call the API with `WEBUI_AUTH_TOKEN` (passed to the backend as `AUTH_TOKEN`) via `Authorization: Bearer <token>`. If `WEBUI_PASSWORD` is not set, `WEBUI_AUTH_TOKEN` is also the sign-in password, so existing token-only setups keep working.

The session cookie is not marked `Secure`. If you serve the WebUI over HTTPS through a reverse proxy, add the `Secure` attribute there.

---

## Integrating with a Live Blocky Instance

1. Set `BLOCKY_URL` to your Blocky server's HTTP API address:
   ```bash
   BLOCKY_URL=http://192.168.1.1:4000 npm run dev
   ```

2. After every save the backend restarts the Blocky container (`BLOCKY_CONTAINER`, via the Docker socket) so it picks up `config.generated.yaml`. Without a Docker socket, it calls `POST /api/lists/refresh` instead — then restart Blocky manually to apply group/DNS changes.

3. **Config generation**: On every save the backend converts `custom.yaml` into Blocky's native `blocking.denylists` / `blocking.allowlists`, `blocking.clientGroupsBlock`, and `customDNS` fields and merges them with `config.yaml` into `config.generated.yaml` (`backend/src/generate-blocky-config.ts`, also available as `npm run generate`). Ads profile list entries are passed through as Blocky definitions (for example URL, file path, inline YAML literal content, regex, or domain).

4. **Log ingestion**: When `BLOCKY_URL` is set, the backend tails Blocky's CSV query log files and streams real entries to the UI:
   - Blocky is configured with `queryLog: { type: csv, target: /app/config/logs, flushInterval: 5s }` (see `config/config.yaml`) — it writes one tab-separated file per day (`YYYY-MM-DD_ALL.log`) into the shared `./config/logs` directory, flushing every 5 seconds
   - The backend creates the `logs` directory world-writable, because Blocky's Docker image runs as a non-root user (uid 100) and must be able to create files in it
   - The backend polls the newest file every second, parses appended lines and pushes them to the SSE stream (`backend/src/services/logIngest.ts`)
   - SQLite history is retained for 7 days; the Logs page shows up to 200 live events and pages history in batches of 200
   - Override the watched directory with the `LOG_DIR` environment variable if your Blocky writes logs elsewhere
   - Without `BLOCKY_URL`, demo mode keeps generating fake entries

---

## Project Structure

```
blocky-webui/
├── backend/
│   ├── src/
│   │   ├── index.ts              # Express app entry
│   │   ├── config/
│   │   │   ├── schema.ts         # Zod schemas + cross-field validation
│   │   │   └── loader.ts         # YAML read/write (atomic)
│   │   ├── routes/
│   │   │   ├── adsProfiles.ts    # CRUD for ads profiles
│   │   │   ├── groups.ts         # CRUD for groups
│   │   │   ├── dns.ts            # CRUD for DNS records
│   │   │   ├── logs.ts           # Log query + SSE stream
│   │   │   └── dashboard.ts      # Aggregated dashboard data
│   │   ├── services/
│   │   │   ├── blockyService.ts  # Reload hook + status check
│   │   │   ├── logIngest.ts      # Tails Blocky's CSV query log (real mode)
│   │   │   └── logService.ts     # Ring buffer + SSE broadcaster
│   │   └── middleware/
│   │       ├── auth.ts           # Optional token auth for API + SSE
│   │       └── errorHandler.ts   # Zod + ValidationError handler
│   ├── package.json
│   └── tsconfig.json
├── frontend/
│   ├── src/
│   │   ├── App.tsx               # Router
│   │   ├── main.tsx              # Entry
│   │   ├── index.css             # Tailwind + component styles
│   │   ├── api/client.ts         # Axios API client + types
│   │   ├── hooks/useLogStream.ts # SSE EventSource hook
│   │   ├── components/
│   │   │   ├── Layout.tsx        # App shell
│   │   │   └── Sidebar.tsx       # Navigation
│   │   └── pages/
│   │       ├── Dashboard.tsx
│   │       ├── AdsProfiles.tsx
│   │       ├── Groups.tsx
│   │       ├── CustomDNS.tsx
│   │       └── Logs.tsx
│   ├── package.json
│   ├── vite.config.ts
│   └── tailwind.config.js
├── config/
│   ├── config.yaml               # Static Blocky config
│   └── custom.yaml               # UI-managed config (sample data included)
└── README.md
```

---

## API Reference

### Ads Profiles
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/ads-profiles` | List all profiles |
| GET | `/api/ads-profiles/:name` | Get one profile |
| POST | `/api/ads-profiles` | Create profile |
| PUT | `/api/ads-profiles/:name` | Update profile |
| DELETE | `/api/ads-profiles/:name` | Delete profile |

### Groups
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/groups` | List all groups |
| POST | `/api/groups` | Create group |
| PUT | `/api/groups/:name` | Update group |
| DELETE | `/api/groups/:name` | Delete group |

### DNS Records
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/dns?type=A&domain=x` | List / filter records |
| POST | `/api/dns` | Create record |
| PUT | `/api/dns/:type/:domain` | Update record |
| DELETE | `/api/dns/:type/:domain` | Delete record |

### Logs
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/logs` | Recent logs (query params: domain, clientIP, group, action, limit) |
| GET | `/events/logs` | SSE stream (same query params for server-side filtering; requires a session cookie or bearer token when auth is enabled) |

### Dashboard
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/dashboard` | Full dashboard payload |
| GET | `/api/version` | Current Blocky version vs latest GitHub release (`?refresh=true` bypasses the release cache) |
| POST | `/api/version/update` | Pull the Blocky image and recreate the container via the Docker socket (auto-rollback on failure) |

### Config Backup
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/config` | Read parsed custom config JSON |
| GET | `/api/config/export` | Download raw `custom.yaml` |
| POST | `/api/config/import` | Import `custom.yaml` content (`{ content: string }`) and apply |
