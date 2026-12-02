import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Logs from './Logs'
import { logsApi } from '../api/client'

vi.mock('../hooks/useLogStream', () => ({
  useLogStream: () => ({ logs: [], connected: true, clear: vi.fn() }),
}))

vi.mock('../api/client', () => ({
  adsProfilesApi: {
    list: vi.fn().mockResolvedValue([]),
  },
  dnsApi: {
    quickAllowlist: vi.fn(),
  },
  logsApi: {
    list: vi.fn(),
    getUpstreams: vi.fn(),
    clear: vi.fn(),
    saveUpstreams: vi.fn(),
  },
}))

function createLogs(start: number, count: number) {
  return Array.from({ length: count }, (_, index) => ({
    id: String(start + index),
    timestamp: new Date().toISOString(),
    clientIP: '192.168.1.10',
    domain: `domain-${start + index}.test`,
    status: 'RESOLVED',
    recordType: 'A',
    action: 'allow' as const,
  }))
}

beforeEach(() => {
  vi.mocked(logsApi.list).mockImplementation(async (params) => {
    const offset = params?.offset ?? 0
    return createLogs(offset, offset === 0 ? 201 : 1)
  })
  vi.mocked(logsApi.getUpstreams).mockResolvedValue([])
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('Logs history pagination', () => {
  it('shows 200 rows per page and navigates to the next page', async () => {
    render(<Logs />)
    fireEvent.click(screen.getByRole('button', { name: 'History' }))

    await waitFor(() => {
      expect(logsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 201, offset: 0 }))
    })
    expect(screen.getByText('domain-0.test')).toBeInTheDocument()
    expect(screen.getByText('domain-199.test')).toBeInTheDocument()
    expect(screen.queryByText('domain-200.test')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => {
      expect(logsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 201, offset: 200 }))
    })
    expect(screen.getByText('domain-200.test')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Previous' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
  })
})
