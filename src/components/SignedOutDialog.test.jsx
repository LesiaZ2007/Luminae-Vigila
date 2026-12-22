/** @vitest-environment jsdom */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { useEffect, useRef, useState } from 'react'
import { render, screen, cleanup, waitFor, fireEvent, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SignedOutDialog from './SignedOutDialog'
import {
  createAuthSession,
  hasSignedInMarker,
  performDeliberateSignOut,
  setSignedInMarker,
} from '@/lib/signedInMarker'

afterEach(cleanup)

describe('SignedOutDialog', () => {
  it('renders an alertdialog explaining saved events may be out of date', () => {
    render(<SignedOutDialog onDismiss={() => {}} />)

    const dialog = screen.getByRole('alertdialog', { name: "You've been signed out" })
    expect(dialog).toBeTruthy()
    expect(dialog.textContent).toMatch(/out of date/i)
    expect(dialog.textContent).toMatch(/resync your calendar/i)
  })

  it('links "Sign in with Google" to /api/auth/google?next=/ in the same window', () => {
    render(<SignedOutDialog onDismiss={() => {}} />)

    const link = screen.getByRole('link', { name: 'Sign in with Google' })
    expect(link.getAttribute('href')).toBe('/api/auth/google?next=/')
    expect(link.getAttribute('target')).toBeNull()
    expect(document.activeElement).toBe(link)
  })

  it('dismisses via "Not now"', async () => {
    const user = userEvent.setup()
    const onDismiss = vi.fn()
    render(<SignedOutDialog onDismiss={onDismiss} />)

    await user.click(screen.getByRole('button', { name: 'Not now' }))
    await waitFor(() => expect(onDismiss).toHaveBeenCalledTimes(1))
  })

  it('dismisses via Escape', async () => {
    const user = userEvent.setup()
    const onDismiss = vi.fn()
    render(<SignedOutDialog onDismiss={onDismiss} />)

    await user.keyboard('{Escape}')
    await waitFor(() => expect(onDismiss).toHaveBeenCalledTimes(1))
  })

  it('dismisses via the backdrop', async () => {
    const user = userEvent.setup()
    const onDismiss = vi.fn()
    render(<SignedOutDialog onDismiss={onDismiss} />)

    const backdrop = screen.getByRole('alertdialog').querySelector('.dialog-backdrop')
    await user.click(backdrop)
    await waitFor(() => expect(onDismiss).toHaveBeenCalledTimes(1))
  })
})

describe('deliberate sign-out form submission', () => {
  afterEach(() => {
    localStorage.clear()
  })

  it('keeps the logout form connected in the DOM after submit and state flush so POST /api/auth/logout is not canceled', async () => {
    setSignedInMarker()
    let resolveAuthMe
    const pendingAuthMe = new Promise(resolve => { resolveAuthMe = resolve })
    let capturedSignal = null
    const fetchImpl = vi.fn((_url, init) => {
      capturedSignal = init?.signal ?? null
      return pendingAuthMe
    })
    const stopTimers = vi.fn()
    const onUserSpy = vi.fn()
    const onSignedOutSpy = vi.fn()
    const swController = { postMessage: vi.fn() }
    let sessionRefOut = null

    function AccountBar() {
      const [currentUser, setCurrentUser] = useState({ id: 'u1', email: 'student@example.edu' })
      const sessionRef = useRef(null)

      useEffect(() => {
        const session = createAuthSession({
          fetchImpl,
          onUser: user => {
            onUserSpy(user)
            setCurrentUser(user)
          },
          onSignedOut: payload => {
            onSignedOutSpy(payload)
            setCurrentUser(null)
          },
          onDeliberateSignOut: stopTimers,
        })
        sessionRef.current = session
        sessionRefOut = session
        // Start an in-flight /api/auth/me before the user submits logout.
        session.check()
      }, [])

      return currentUser ? (
        <form
          action="/api/auth/logout"
          method="POST"
          onSubmit={() => performDeliberateSignOut(sessionRef.current, { swController })}
        >
          <button type="submit">Sign out</button>
        </form>
      ) : (
        <a href="/login">Sign in to sync</a>
      )
    }

    render(<AccountBar />)
    const form = screen.getByRole('button', { name: 'Sign out' }).closest('form')
    expect(form).toBeTruthy()
    expect(form.isConnected).toBe(true)

    const notCanceled = fireEvent.submit(form)

    // Flush React 19 state updates and microtasks that run before the browser
    // dispatches the default form submission.
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(notCanceled).toBe(true)
    expect(form.isConnected).toBe(true)
    expect(hasSignedInMarker()).toBe(false)
    expect(stopTimers).toHaveBeenCalledTimes(1)
    expect(swController.postMessage).toHaveBeenCalledWith({ type: 'clear-shell' })
    expect(capturedSignal?.aborted).toBe(true)
    expect(onSignedOutSpy).not.toHaveBeenCalled()

    // A racing /api/sync 401 or late /api/auth/me 200 during navigation must
    // neither unmount the form nor reopen the dialog or restore the marker.
    await act(async () => {
      sessionRefOut.handleSyncUnauthorized()
      resolveAuthMe({
        ok: true,
        status: 200,
        json: async () => ({ user: { id: 'u1', email: 'student@example.edu' } }),
      })
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(form.isConnected).toBe(true)
    expect(onUserSpy).not.toHaveBeenCalled()
    expect(onSignedOutSpy).not.toHaveBeenCalled()
    expect(hasSignedInMarker()).toBe(false)
  })
})
