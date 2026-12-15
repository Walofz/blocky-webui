import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AuthGate from '../components/AuthGate'
import { authApi } from '../api/client'

function httpError(status: number, error?: string) {
  return Object.assign(new Error(`HTTP ${status}`), {
    isAxiosError: true,
    response: { status, data: error ? { error } : {} },
  })
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('AuthGate', () => {
  it('shows the sign-in form when there is no session and enters the app after a successful login', async () => {
    const session = vi.spyOn(authApi, 'session')
      .mockRejectedValueOnce(httpError(401))
      .mockResolvedValue({ authEnabled: true, username: 'admin' })
    const login = vi.spyOn(authApi, 'login').mockResolvedValue({ authEnabled: true, username: 'admin' })

    render(<AuthGate><div>Protected content</div></AuthGate>)

    fireEvent.change(await screen.findByLabelText('Username'), { target: { value: 'admin' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'test-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    await waitFor(() => expect(screen.getByText('Protected content')).toBeInTheDocument())
    expect(login).toHaveBeenCalledWith('admin', 'test-password')
    expect(session).toHaveBeenCalledTimes(1)
  })

  it('shows the server error when the credentials are rejected and stays on the form', async () => {
    vi.spyOn(authApi, 'session').mockRejectedValue(httpError(401))
    vi.spyOn(authApi, 'login').mockRejectedValue(httpError(401, 'Invalid username or password'))

    render(<AuthGate><div>Protected content</div></AuthGate>)

    fireEvent.change(await screen.findByLabelText('Username'), { target: { value: 'admin' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid username or password')
    expect(screen.queryByText('Protected content')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Password')).toHaveValue('')
  })

  it('skips the form when the session is already valid', async () => {
    vi.spyOn(authApi, 'session').mockResolvedValue({ authEnabled: true, username: 'admin' })

    render(<AuthGate><div>Protected content</div></AuthGate>)

    expect(await screen.findByText('Protected content')).toBeInTheDocument()
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument()
  })
})
