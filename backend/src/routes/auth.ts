import { Router, Request, Response, NextFunction } from 'express'
import { z } from 'zod'
import { getWebuiCredentials, isAuthEnabled, isRequestAuthenticated, verifyCredentials } from '../middleware/auth'
import {
  clearFailedLogins,
  clearSessionCookie,
  createSession,
  deleteSession,
  isLoginBlocked,
  readSessionCookie,
  recordFailedLogin,
  setSessionCookie,
} from '../services/authSessions'

const router = Router()

const LoginSchema = z.object({
  username: z.string().trim().min(1, 'Username is required').max(200),
  password: z.string().min(1, 'Password is required').max(500),
})

// Mounted before the global requireAuth, so these endpoints are always reachable.

// Reports whether the current browser has a valid session (200) or must sign in (401).
router.get('/session', (req: Request, res: Response) => {
  if (!isRequestAuthenticated(req)) {
    res.status(401).json({ error: 'Unauthorized' })
    return
  }

  res.json({ authEnabled: isAuthEnabled(), username: getWebuiCredentials().username })
})

router.post('/login', (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!isAuthEnabled()) {
      res.json({ authEnabled: false })
      return
    }

    const ip = req.ip ?? 'unknown'
    if (isLoginBlocked(ip)) {
      res.status(429).json({ error: 'Too many failed sign-in attempts. Try again in 15 minutes.' })
      return
    }

    const { username, password } = LoginSchema.parse(req.body)
    if (!verifyCredentials(username, password)) {
      recordFailedLogin(ip)
      res.status(401).json({ error: 'Invalid username or password' })
      return
    }

    clearFailedLogins(ip)
    setSessionCookie(res, createSession())
    res.json({ authEnabled: true, username: getWebuiCredentials().username })
  } catch (err) {
    next(err)
  }
})

router.post('/logout', (req: Request, res: Response) => {
  deleteSession(readSessionCookie(req))
  clearSessionCookie(res)
  res.json({ ok: true })
})

export default router
