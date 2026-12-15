import React, { FormEvent, useEffect, useState } from 'react'
import axios from 'axios'
import { ShieldCheck } from 'lucide-react'
import { AUTH_REQUIRED_EVENT, authApi } from '../api/client'

export default function AuthGate({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<'checking' | 'login' | 'ready' | 'error'>('checking')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const verifySession = async () => {
    setStatus('checking')
    try {
      await authApi.session()
      setError('')
      setStatus('ready')
    } catch (err) {
      if (axios.isAxiosError(err) && err.response?.status === 401) {
        setStatus('login')
        return
      }
      setError('Could not connect to the backend.')
      setStatus('error')
    }
  }

  useEffect(() => {
    const handleSessionExpired = () => {
      setPassword('')
      setError('Your session has expired. Sign in again.')
      setStatus('login')
    }
    window.addEventListener(AUTH_REQUIRED_EVENT, handleSessionExpired)
    void verifySession()
    return () => window.removeEventListener(AUTH_REQUIRED_EVENT, handleSessionExpired)
  }, [])

  const submitLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSubmitting(true)
    setError('')
    try {
      await authApi.login(username.trim(), password)
      setPassword('')
      setError('')
      setStatus('ready')
    } catch (err) {
      const serverMessage = axios.isAxiosError(err) ? err.response?.data?.error : undefined
      setPassword('')
      setError(typeof serverMessage === 'string' ? serverMessage : 'Could not connect to the backend.')
    } finally {
      setSubmitting(false)
    }
  }

  if (status === 'ready') return <>{children}</>
  if (status === 'checking') {
    return <div className="flex min-h-screen items-center justify-center text-slate-500">Checking connection…</div>
  }
  if (status === 'error') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 text-slate-600">
        <p>{error}</p>
        <button className="btn-primary" onClick={() => void verifySession()}>Retry</button>
      </div>
    )
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 p-4 dark:bg-gray-950">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <ShieldCheck className="text-emerald-600 dark:text-emerald-400" size={40} strokeWidth={1.8} />
          <h1 className="text-2xl font-bold tracking-tight text-gray-900 dark:text-white">Blocky</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">Sign in to manage DNS protection</p>
        </div>

        <form
          aria-label="Sign in"
          className="space-y-4 rounded-xl bg-white p-6 shadow dark:bg-gray-900"
          onSubmit={submitLogin}
        >
          <label className="block space-y-1 text-sm text-gray-600 dark:text-gray-300">
            <span>Username</span>
            <input
              autoComplete="username"
              autoFocus
              className="input w-full"
              onChange={(event) => setUsername(event.target.value)}
              type="text"
              value={username}
            />
          </label>
          <label className="block space-y-1 text-sm text-gray-600 dark:text-gray-300">
            <span>Password</span>
            <input
              autoComplete="current-password"
              className="input w-full"
              onChange={(event) => setPassword(event.target.value)}
              type="password"
              value={password}
            />
          </label>
          {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
          <button
            className="btn-primary w-full"
            disabled={submitting || !username.trim() || !password}
            type="submit"
          >
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
    </div>
  )
}
