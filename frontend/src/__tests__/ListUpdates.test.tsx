import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ListUpdates from '../pages/ListUpdates'
import { listUpdatesApi, ListUpdateStatus } from '../api/client'

vi.mock('../api/client', () => ({
  listUpdatesApi: {
    getStatus: vi.fn(),
    getCounts: vi.fn(),
    getStatisticsSettings: vi.fn(),
    setStatisticsEnabled: vi.fn(),
    saveSchedule: vi.fn(),
    refreshNow: vi.fn(),
  },
}))

const initialStatus: ListUpdateStatus = {
  schedule: { enabled: false, cronExpression: '0 3 * * *' },
  running: false,
  lastRunAt: null,
  lastResult: null,
  nextRunAt: null,
}

beforeEach(() => {
  vi.mocked(listUpdatesApi.getStatus).mockResolvedValue(initialStatus)
  vi.mocked(listUpdatesApi.getCounts).mockResolvedValue({
    available: true,
    lists: {
      denylist: { ads: 12345, tracking: 5000 },
      allowlist: { ads: 30 },
    },
  })
  vi.mocked(listUpdatesApi.getStatisticsSettings).mockResolvedValue({ enabled: false, managed: false })
  vi.mocked(listUpdatesApi.setStatisticsEnabled).mockImplementation(async (enabled) => ({
    enabled,
    managed: true,
    reload: { ok: true, message: `Blocky restarted with statistics ${enabled ? 'enabled' : 'disabled'}` },
  }))
  vi.mocked(listUpdatesApi.saveSchedule).mockImplementation(async (schedule) => ({ ...initialStatus, schedule }))
  vi.mocked(listUpdatesApi.refreshNow).mockResolvedValue({
    ...initialStatus,
    ok: true,
    message: 'Blocky list refresh started successfully',
    refreshedAt: new Date().toISOString(),
    lastRunAt: new Date().toISOString(),
    lastResult: { ok: true, message: 'Blocky list refresh started successfully' },
  })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('List Updates', () => {
  it('shows parsed blocklist and allowlist entry counts per profile', async () => {
    render(<ListUpdates />)

    expect(await screen.findByText('12,345')).toBeInTheDocument()
    expect(screen.getByText('30')).toBeInTheDocument()
    expect(screen.getByText('12,375')).toBeInTheDocument()
    expect(screen.getAllByText('5,000')).toHaveLength(2)
  })

  it('explains that Blocky statistics must be enabled when counts are unavailable', async () => {
    vi.mocked(listUpdatesApi.getCounts).mockResolvedValue({
      available: false,
      message: 'Blocky statistics are disabled. Set statistics.enable: true in config/config.yaml and restart Blocky.',
      lists: { denylist: {}, allowlist: {} },
    })
    render(<ListUpdates />)

    expect(await screen.findByRole('status')).toHaveTextContent('statistics.enable: true')
  })

  it('lets the user enable Blocky statistics and applies the setting', async () => {
    render(<ListUpdates />)

    const toggle = await screen.findByRole('checkbox', { name: 'Enable Blocky statistics' })
    fireEvent.click(toggle)

    await waitFor(() => {
      expect(listUpdatesApi.setStatisticsEnabled).toHaveBeenCalledWith(true)
    })
    expect(await screen.findByRole('status')).toHaveTextContent('Blocky restarted with statistics enabled')
    expect(toggle).toBeChecked()
  })

  it('lets the user disable Blocky statistics', async () => {
    vi.mocked(listUpdatesApi.getStatisticsSettings).mockResolvedValue({ enabled: true, managed: true })
    render(<ListUpdates />)

    const toggle = await screen.findByRole('checkbox', { name: 'Enable Blocky statistics' })
    expect(toggle).toBeChecked()
    fireEvent.click(toggle)

    await waitFor(() => {
      expect(listUpdatesApi.setStatisticsEnabled).toHaveBeenCalledWith(false)
    })
    expect(await screen.findByRole('status')).toHaveTextContent('Blocky restarted with statistics disabled')
    expect(toggle).not.toBeChecked()
  })

  it('saves an enabled cron schedule', async () => {
    render(<ListUpdates />)

    fireEvent.click(await screen.findByRole('checkbox', { name: 'Enable scheduled list updates' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Cron expression' }), { target: { value: '0 */6 * * *' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save schedule' }))

    await waitFor(() => {
      expect(listUpdatesApi.saveSchedule).toHaveBeenCalledWith({ enabled: true, cronExpression: '0 */6 * * *' })
    })
    expect(await screen.findByRole('status')).toHaveTextContent('List update schedule saved')
  })

  it('starts a manual list refresh', async () => {
    render(<ListUpdates />)

    fireEvent.click(await screen.findByRole('button', { name: 'Update now' }))

    await waitFor(() => expect(listUpdatesApi.refreshNow).toHaveBeenCalledTimes(1))
    expect(await screen.findByRole('status')).toHaveTextContent('Blocky list refresh started successfully')
  })
})