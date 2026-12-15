import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Layout from '../components/Layout'
import { authApi } from '../api/client'
import { ThemeProvider } from '../theme/ThemeContext'

function renderLayout(initialPath = '/') {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<div>Dashboard</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </ThemeProvider>
  )
}

beforeEach(() => {
  window.localStorage.clear()
  document.documentElement.classList.remove('dark')
  document.documentElement.style.fontSize = ''
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }),
  })
})

beforeEach(() => {
  vi.spyOn(authApi, 'session').mockResolvedValue({ authEnabled: false })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Layout theme toggle', () => {
  it('uses stored dark mode on startup', async () => {
    window.localStorage.setItem('blocky-ui-theme', 'dark')

    renderLayout()

    await waitFor(() => {
      expect(document.documentElement).toHaveClass('dark')
    })
  })

  it('toggles dark mode and persists it to localStorage', async () => {
    renderLayout()

    const toggleButton = screen.getAllByRole('button', { name: 'Toggle color theme' })[0]

    fireEvent.click(toggleButton)

    await waitFor(() => {
      expect(document.documentElement).toHaveClass('dark')
      expect(window.localStorage.getItem('blocky-ui-theme')).toBe('dark')
    })

    fireEvent.click(toggleButton)

    await waitFor(() => {
      expect(document.documentElement).not.toHaveClass('dark')
      expect(window.localStorage.getItem('blocky-ui-theme')).toBe('light')
    })
  })

  it('shows the current page name in the mobile header', () => {
    renderLayout()

    expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeInTheDocument()
  })
})

describe('Layout font size control', () => {
  it('defaults to 100% and persists changes from the sidebar controls', async () => {
    renderLayout()

    await waitFor(() => {
      expect(document.documentElement.style.fontSize).toBe('100%')
    })

    fireEvent.click(screen.getByRole('button', { name: 'Increase font size' }))

    await waitFor(() => {
      expect(document.documentElement.style.fontSize).toBe('112.5%')
      expect(window.localStorage.getItem('blocky-ui-font-size')).toBe('112.5')
      expect(screen.getByText('112.5%')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Decrease font size' }))

    await waitFor(() => {
      expect(document.documentElement.style.fontSize).toBe('100%')
      expect(window.localStorage.getItem('blocky-ui-font-size')).toBe('100')
    })
  })

  it('applies a stored font size on startup and ignores invalid values', async () => {
    window.localStorage.setItem('blocky-ui-font-size', '125')
    const { unmount } = renderLayout()

    await waitFor(() => {
      expect(document.documentElement.style.fontSize).toBe('125%')
    })

    unmount()
    window.localStorage.setItem('blocky-ui-font-size', '999')

    renderLayout()

    await waitFor(() => {
      expect(document.documentElement.style.fontSize).toBe('100%')
    })
  })

  it('disables the buttons at the minimum and maximum font sizes', async () => {
    window.localStorage.setItem('blocky-ui-font-size', '87.5')
    const { unmount } = renderLayout()

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Decrease font size' })).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Increase font size' })).toBeEnabled()
    })

    unmount()
    window.localStorage.setItem('blocky-ui-font-size', '137.5')

    renderLayout()

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Increase font size' })).toBeDisabled()
    })
  })
})
