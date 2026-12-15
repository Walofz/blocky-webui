import { createHash, timingSafeEqual } from 'crypto'
import { Request, Response, NextFunction } from 'express'
import { isValidSession, readSessionCookie } from '../services/authSessions'

export interface WebuiCredentials {
  username: string
  password: string
}

// WEBUI_USERNAME / WEBUI_PASSWORD drive the sign-in form.
// AUTH_TOKEN is still accepted: it is the password when WEBUI_PASSWORD is unset,
// and it remains valid as a Bearer / x-api-token for scripts.
export function getWebuiCredentials(): WebuiCredentials {
  return {
    username: process.env.WEBUI_USERNAME?.trim() || 'admin',
    password: process.env.WEBUI_PASSWORD?.trim() || process.env.AUTH_TOKEN?.trim() || '',
  }
}

export function isAuthEnabled(): boolean {
  return getWebuiCredentials().password.length > 0
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest()
}

function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b))
}

export function verifyCredentials(username: string, password: string): boolean {
  const expected = getWebuiCredentials()
  if (!expected.password) return false
  // Evaluate both comparisons so the response time does not reveal which field was wrong.
  const usernameMatches = safeEqual(username, expected.username)
  const passwordMatches = safeEqual(password, expected.password)
  return usernameMatches && passwordMatches
}

function readApiToken(req: Request): string | null {
  const authHeader = req.header('authorization')
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.slice('Bearer '.length).trim()
  }

  const apiToken = req.header('x-api-token')
  if (apiToken?.trim()) {
    return apiToken.trim()
  }

  return null
}

function isApiTokenValid(req: Request): boolean {
  const configuredToken = process.env.AUTH_TOKEN?.trim() || ''
  const token = readApiToken(req)
  return configuredToken.length > 0 && token !== null && safeEqual(token, configuredToken)
}

export function isRequestAuthenticated(req: Request): boolean {
  if (!isAuthEnabled()) return true
  return isValidSession(readSessionCookie(req)) || isApiTokenValid(req)
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!isRequestAuthenticated(req)) {
    res.status(401).json({ error: 'Unauthorized' })
    return
  }

  next()
}
