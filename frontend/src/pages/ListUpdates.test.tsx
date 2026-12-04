import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ListUpdates from './ListUpdates'
import { listUpdatesApi, ListUpdateStatus } from '../api/client'

vi.mock('../api/client', () => ({
  listUpdatesApi: {
    getStatus: vi.fn(),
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