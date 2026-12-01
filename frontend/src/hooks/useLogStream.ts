import { useState, useEffect, useCallback } from 'react'
import { AUTH_REQUIRED_EVENT, getAuthToken, LogEntry } from '../api/client'

interface SSEFilters {
  domain?: string
  clientIP?: string
  status?: string
  recordType?: string
  action?: string
}

export function useLogStream(filters: SSEFilters, maxEntries = 200) {
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [connected, setConnected] = useState(false)

  const buildUrl = useCallback(() => {
    const params = new URLSearchParams()
    if (filters.domain) params.set('domain', filters.domain)
    if (filters.clientIP) params.set('clientIP', filters.clientIP)
    if (filters.status) params.set('status', filters.status)
    if (filters.recordType) params.set('recordType', filters.recordType)
    if (filters.action) params.set('action', filters.action)
    const qs = params.toString()
    return `/events/logs${qs ? `?${qs}` : ''}`
  }, [filters.domain, filters.clientIP, filters.status, filters.recordType, filters.action])

  useEffect(() => {
    let active = true
    let controller: AbortController | null = null
    let reconnectTimer: number | null = null
    setLogs([])

    const connect = async () => {
      while (active) {
        controller = new AbortController()
        try {
          const token = getAuthToken()
          const response = await fetch(buildUrl(), {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
            signal: controller.signal,
          })

          if (response.status === 401) {
            window.dispatchEvent(new Event(AUTH_REQUIRED_EVENT))
            break
          }
          if (!response.ok || !response.body) {
            throw new Error(`Log stream failed with status ${response.status}`)
          }

          setConnected(true)
          const reader = response.body.getReader()
          const decoder = new TextDecoder()
          let buffer = ''

          try {
            while (active) {
              const { value, done } = await reader.read()
              if (done) break
              buffer += decoder.decode(value, { stream: true })

              let delimiter = buffer.match(/\r?\n\r?\n/)
              while (delimiter?.index !== undefined) {
                const frame = buffer.slice(0, delimiter.index)
                buffer = buffer.slice(delimiter.index + delimiter[0].length)
                const data = frame
                  .split(/\r?\n/)
                  .filter((line) => line.startsWith('data:'))
                  .map((line) => line.slice(5).replace(/^ /, ''))
                  .join('\n')

                if (data) {
                  try {
                    const entry: LogEntry = JSON.parse(data)
                    setLogs((prev) => [entry, ...prev].slice(0, maxEntries))
                  } catch {
                    // Ignore malformed SSE events.
                  }
                }
                delimiter = buffer.match(/\r?\n\r?\n/)
              }
            }
          } finally {
            reader.releaseLock()
          }
        } catch {
          if (controller.signal.aborted) break
        }

        setConnected(false)
        if (active) {
          await new Promise<void>((resolve) => {
            reconnectTimer = window.setTimeout(resolve, 1000)
          })
        }
      }

      setConnected(false)
    }

    void connect()

    return () => {
      active = false
      controller?.abort()
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer)
      setConnected(false)
    }
  }, [buildUrl, maxEntries])

  const clear = useCallback(() => setLogs([]), [])

  return { logs, connected, clear }
}
