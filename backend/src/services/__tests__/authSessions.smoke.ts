import assert from 'assert'
import type { Request } from 'express'
import { getWebuiCredentials, isAuthEnabled, isRequestAuthenticated, verifyCredentials } from '../../middleware/auth'
import {
  createSession,
  deleteSession,
  isLoginBlocked,
  isValidSession,
  readSessionCookie,
  recordFailedLogin,
  SESSION_TTL_MS,
} from '../authSessions'

function fakeRequest(headers: Record<string, string>): Request {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]))
  return { header: (name: string) => lower[name.toLowerCase()] } as unknown as Request
}

function main() {
  // Auth disabled when no password is configured.
  delete process.env.WEBUI_PASSWORD
  delete process.env.AUTH_TOKEN
  delete process.env.WEBUI_USERNAME
  assert.strictEqual(isAuthEnabled(), false)
  assert.strictEqual(isRequestAuthenticated(fakeRequest({})), true)

  // Dedicated username/password.
  process.env.WEBUI_USERNAME = 'admin'
  process.env.WEBUI_PASSWORD = 's3cret-pass'
  assert.strictEqual(isAuthEnabled(), true)
  assert.strictEqual(verifyCredentials('admin', 's3cret-pass'), true)
  assert.strictEqual(verifyCredentials('admin', 'wrong'), false)
  assert.strictEqual(verifyCredentials('someone', 's3cret-pass'), false)

  // Default username is "admin".
  delete process.env.WEBUI_USERNAME
  assert.strictEqual(getWebuiCredentials().username, 'admin')
  process.env.WEBUI_USERNAME = 'admin'

  // AUTH_TOKEN doubles as the password when WEBUI_PASSWORD is unset (backward compatibility).
  delete process.env.WEBUI_PASSWORD
  process.env.AUTH_TOKEN = 'legacy-token'
  assert.strictEqual(getWebuiCredentials().password, 'legacy-token')
  assert.strictEqual(verifyCredentials('admin', 'legacy-token'), true)
  assert.strictEqual(isRequestAuthenticated(fakeRequest({ authorization: 'Bearer legacy-token' })), true)
  assert.strictEqual(isRequestAuthenticated(fakeRequest({ 'x-api-token': 'nope' })), false)
  process.env.WEBUI_PASSWORD = 's3cret-pass'

  // Sessions: cookie parsing, validity, expiry, deletion.
  const sessionId = createSession()
  const cookieRequest = fakeRequest({ cookie: `theme=dark; blocky_session=${sessionId}; other=1` })
  assert.strictEqual(readSessionCookie(cookieRequest), sessionId)
  assert.strictEqual(readSessionCookie(fakeRequest({ cookie: 'theme=dark' })), undefined)
  assert.strictEqual(isRequestAuthenticated(cookieRequest), true)
  assert.strictEqual(isRequestAuthenticated(fakeRequest({ cookie: 'blocky_session=forged' })), false)

  const now = Date.now()
  const expiringId = createSession(now)
  assert.strictEqual(isValidSession(expiringId, now + SESSION_TTL_MS - 1), true)
  assert.strictEqual(isValidSession(expiringId, now + SESSION_TTL_MS + 1), false)

  deleteSession(sessionId)
  assert.strictEqual(isValidSession(sessionId), false)
  assert.strictEqual(isRequestAuthenticated(cookieRequest), false)

  // Login throttling: 10 failures within the window block further attempts until it passes.
  const ip = '10.0.0.7'
  for (let i = 0; i < 9; i++) recordFailedLogin(ip, now)
  assert.strictEqual(isLoginBlocked(ip, now), false)
  recordFailedLogin(ip, now)
  assert.strictEqual(isLoginBlocked(ip, now), true)
  assert.strictEqual(isLoginBlocked(ip, now + 15 * 60 * 1000), false)

  console.log('authSessions smoke test passed')
}

main()
