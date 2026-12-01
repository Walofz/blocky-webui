import React, { FormEvent, useEffect, useState } from 'react'
import axios from 'axios'
import { AUTH_REQUIRED_EVENT, clearAuthToken, dashboardApi, setAuthToken } from '../api/client'

export default function AuthGate({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<'checking' | 'login' | 'ready' | 'error'>('checking')
  const [token, setToken] = useState('')
  const [error, setError] = useState('')

  const verifyAccess = async (showTokenError = false) => {
    setStatus('checking')
    try {
      await dashboardApi.get()
      setError('')
      setStatus('ready')
    } catch (err) {
      if (axios.isAxiosError(err) && err.response?.status === 401) {
        clearAuthToken()
        setError(showTokenError ? 'The API token is invalid.' : '')
        setStatus('login')
        return
      }
      setError('Could not connect to the backend.')
      setStatus('error')
    }
  }

  useEffect(() => {
    const handleUnauthorized = () => {
      clearAuthToken()
      setError('Authentication expired. Enter the API token again.')
      setStatus('login')
    }
    window.addEventListener(AUTH_REQUIRED_EVENT, handleUnauthorized)
    void verifyAccess()
    return () => window.removeEventListener(AUTH_REQUIRED_EVENT, handleUnauthorized)
  }, [])

  const submitToken = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setStatus('checking')
    setError('')
    setAuthToken(token)
    await verifyAccess(true)
    setToken('')
  }

  if (status === 'ready') return <>{children}</>
  if (status === 'checking') {
    return <div className="flex min-h-screen items-center justify-center text-slate-500">Checking connection…</div>
  }
  if (status === 'error') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 text-slate-600">
        <p>{error}</p>
        <button className="btn-primary" onClick={() => void verifyAccess()}>Retry</button>
      </div>
    )
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <form className="w-full max-w-sm space-y-4 rounded-xl bg-white p-6 shadow" onSubmit={submitToken}>
        <h1 className="text-xl font-semibold text-slate-900">Authentication required</h1>
        <label className="block space-y-1 text-sm text-slate-600">
          <span>API token</span>
          <input
            autoComplete="current-password"
            className="input w-full"
            onChange={(event) => setToken(event.target.value)}
            type="password"
            value={token}
          />
        </label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button className="btn-primary w-full" disabled={!token.trim()} type="submit">
          Sign in
        </button>
      </form>
    </div>
  )
}
