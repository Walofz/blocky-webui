import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useLogStream } from '../hooks/useLogStream'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.sessionStorage.clear()
})

describe('useLogStream', () => {
  it('keeps the latest 200 realtime events and relies on the session cookie', async () => {
    const events = Array.from({ length: 205 }, (_, index) => ({
      id: String(index),
      timestamp: new Date().toISOString(),
      clientIP: '192.168.1.10',
      domain: `domain-${index}.test`,
      status: 'RESOLVED',
      action: 'allow',
    }))
    const payload = new TextEncoder().encode(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''))
    const fetchMock = vi.fn().mockImplementation(async () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(payload)
        controller.close()
      },
    }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    const { result } = renderHook(() => useLogStream({}))

    await waitFor(() => expect(result.current.logs).toHaveLength(200))
    expect(result.current.logs[0].domain).toBe('domain-204.test')
    expect(result.current.logs[199].domain).toBe('domain-5.test')
    expect(fetchMock.mock.calls[0][0]).toBe('/events/logs')
    expect(fetchMock.mock.calls[0][1].credentials).toBe('same-origin')
    expect(fetchMock.mock.calls[0][1].headers).toBeUndefined()
  })
})
