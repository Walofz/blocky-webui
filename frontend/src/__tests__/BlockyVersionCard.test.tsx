import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import BlockyVersionCard from '../components/BlockyVersionCard'
import { blockyVersionApi, BlockyVersionInfo } from '../api/client'

vi.mock('../api/client', () => ({
  blockyVersionApi: {
    get: vi.fn(),
  },
}))

const baseInfo: BlockyVersionInfo = {
  currentVersion: 'v0.38.0',
  currentVersionSource: 'blocky',
  currentVersionError: null,
  latestVersion: 'v0.38.0',
  latestReleaseName: 'v0.38.0',
  releaseUrl: 'https://github.com/0xERR0R/blocky/releases/tag/v0.38.0',
  publishedAt: '2026-12-04T22:06:48Z',
  updateAvailable: false,
  checkedAt: '2026-12-14T10:00:00.000Z',
  cached: false,
  latestReleaseError: null,
  updateCommand: 'docker compose pull blocky && docker compose up -d blocky',
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('BlockyVersionCard', () => {
  it('shows the current and latest versions when Blocky is up to date', async () => {
    vi.mocked(blockyVersionApi.get).mockResolvedValue(baseInfo)

    render(<BlockyVersionCard />)

    expect(await screen.findByText('Up to date')).toBeInTheDocument()
    expect(screen.getByText('v0.38.0', { selector: 'span' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /v0\.38\.0/ })).toHaveAttribute(
      'href',
      'https://github.com/0xERR0R/blocky/releases/tag/v0.38.0',
    )
  })

  it('shows update instructions when a newer GitHub release exists', async () => {
    vi.mocked(blockyVersionApi.get).mockResolvedValue({
      ...baseInfo,
      latestVersion: 'v0.39.0',
      latestReleaseName: 'v0.39.0',
      updateAvailable: true,
    })

    render(<BlockyVersionCard />)

    expect(await screen.findByText('Update available')).toBeInTheDocument()
    expect(screen.getByText(/Blocky v0\.39\.0 is available/)).toBeInTheDocument()
    expect(screen.getByText('docker compose pull blocky && docker compose up -d blocky')).toBeInTheDocument()
  })

  it('checks GitHub again when Check now is clicked', async () => {
    vi.mocked(blockyVersionApi.get).mockResolvedValue(baseInfo)

    render(<BlockyVersionCard />)
    await screen.findByText('Up to date')

    fireEvent.click(screen.getByRole('button', { name: /Check now/ }))

    await waitFor(() => {
      expect(blockyVersionApi.get).toHaveBeenCalledWith(true)
    })
  })

  it('shows the current version even when the GitHub check fails', async () => {
    vi.mocked(blockyVersionApi.get).mockResolvedValue({
      ...baseInfo,
      latestVersion: null,
      releaseUrl: null,
      updateAvailable: null,
      latestReleaseError: 'GitHub API rate limit reached. Try again later or configure GITHUB_TOKEN.',
    })

    render(<BlockyVersionCard />)

    expect(await screen.findByText('v0.38.0')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('GitHub API rate limit reached')
  })
})
