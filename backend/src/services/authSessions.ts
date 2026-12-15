import { randomBytes } from 'crypto'
import { Request, Response } from 'express'

export const SESSION_COOKIE = 'blocky_session'
export const SESSION_TTL_MS = 24 * 60 * 60 * 1000

const MAX_FAILED_LOGINS = 10
const FAILED_LOGIN_WINDOW_MS = 15 * 60 * 1000

// In-memory store: sessions are lost when the backend restarts (users sign in again).
const sessions = new Map<string, number>() // session id -> expiry timestamp (ms)
const failedLogins = new Map<string, { count: number; windowStart: number }>()

function pruneExpiredSessions(now: number): void {
  for (const [id, expiresAt] of sessions) {
    if (expiresAt <= now) sessions.delete(id)
  }
}

export function createSession(now = Date.now()): string {
  pruneExpiredSessions(now)
  const id = randomBytes(32).toString('hex')
  sessions.set(id, now + SESSION_TTL_MS)
  return id
}

export function isValidSession(id: string | undefined, now = Date.now()): boolean {
  if (!id) return false
  const expiresAt = sessions.get(id)
  if (expiresAt === undefined) return false
  if (expiresAt <= now) {
    sessions.delete(id)
    return false
  }
  return true
}

export function deleteSession(id: string | undefined): void {
  if (id) sessions.delete(id)
}

export function readSessionCookie(req: Request): string | undefined {
  const header = req.header('cookie')
  if (!header) return undefined

  for (const part of header.split(';')) {
    const separator = part.indexOf('=')
    if (separator === -1) continue
    if (part.slice(0, separator).trim() === SESSION_COOKIE) {
      return part.slice(separator + 1).trim() || undefined
    }
  }
  return undefined
}

export function setSessionCookie(res: Response, id: string): void {
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE}=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_MS / 1000}`,
  )
}

export function clearSessionCookie(res: Response): void {
  res.append('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`)
}

// ─── Brute-force protection for the login endpoint ───────────────────────────

export function isLoginBlocked(ip: string, now = Date.now()): boolean {
  const entry = failedLogins.get(ip)
  if (!entry) return false
  if (now - entry.windowStart >= FAILED_LOGIN_WINDOW_MS) {
    failedLogins.delete(ip)
    return false
  }
  return entry.count >= MAX_FAILED_LOGINS
}

export function recordFailedLogin(ip: string, now = Date.now()): void {
  const entry = failedLogins.get(ip)
  if (!entry || now - entry.windowStart >= FAILED_LOGIN_WINDOW_MS) {
    failedLogins.set(ip, { count: 1, windowStart: now })
    return
  }
  entry.count += 1
}

export function clearFailedLogins(ip: string): void {
  failedLogins.delete(ip)
}
