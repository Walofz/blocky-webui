import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AuthGate from '../components/AuthGate'
import { dashboardApi, DashboardData } from '../api/client'

const dashboardData: DashboardData = {
  stats: { totalQueries: 0, blocked: 0, allowed: 0, blockRate: 0 },
  topBlockedDomains: [],
  topClients: [],
  timelines: { '1h': [], '24h': [], '7d': [] },
  groupsHealth: [],
  system: { up: false, lastReloadAt: null, lastReloadStatus: 'unconfigured', configVersion: 0 },
  configSummary: { adsProfileCount: 0, groupCount: 0, dnsRecordCount: 0 },
}

afterEach(() => {
  cleanup()
  window.sessionStorage.clear()
  vi.restoreAllMocks()
})

describe('AuthGate', () => {
  it('prompts for a token after an unauthorized response and verifies it', async () => {
    const unauthorized = Object.assign(new Error('Unauthorized'), {
      isAxiosError: true,
      response: { status: 401 },
    })
    const getDashboard = vi.spyOn(dashboardApi, 'get')
      .mockRejectedValueOnce(unauthorized)
      .mockResolvedValueOnce(dashboardData)

    render(<AuthGate><div>Protected content</div></AuthGate>)

    fireEvent.change(await screen.findByLabelText('API token'), { target: { value: 'test-token' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    await waitFor(() => expect(screen.getByText('Protected content')).toBeInTheDocument())
    expect(window.sessionStorage.getItem('blocky-auth-token')).toBe('test-token')
    expect(getDashboard).toHaveBeenCalledTimes(2)
  })
})
