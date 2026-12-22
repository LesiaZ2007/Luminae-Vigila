/** @vitest-environment jsdom */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  SIGNED_IN_MARKER_KEY,
  hasSignedInMarker,
  setSignedInMarker,
  clearSignedInMarker,
  isSignedInMarkerClearedEvent,
  performDeliberateSignOut,
  createAuthSession,
} from './signedInMarker'

function makeDeferred() {
  let resolve, reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }
}

beforeEach(() => {
  localStorage.clear()
})

describe('signed-in marker', () => {
  it('defaults to false when never signed in', () => {
    expect(hasSignedInMarker()).toBe(false)
  })

  it('stores only a minimal flag with no token or email', () => {
    setSignedInMarker()
    expect(hasSignedInMarker()).toBe(true)
    expect(localStorage.getItem(SIGNED_IN_MARKER_KEY)).toBe('1')
  })

  it('clears the marker on deliberate sign-out', () => {
    setSignedInMarker()
    clearSignedInMarker()
    expect(hasSignedInMarker()).toBe(false)
    expect(localStorage.getItem(SIGNED_IN_MARKER_KEY)).toBeNull()
  })

  it('detects cross-tab storage removal and clear events', () => {
    expect(isSignedInMarkerClearedEvent({ key: SIGNED_IN_MARKER_KEY, newValue: null })).toBe(true)
    expect(isSignedInMarkerClearedEvent({ key: SIGNED_IN_MARKER_KEY, newValue: '0' })).toBe(true)
    expect(isSignedInMarkerClearedEvent({ key: null, newValue: null })).toBe(true)
    expect(isSignedInMarkerClearedEvent({ key: SIGNED_IN_MARKER_KEY, newValue: '1' })).toBe(false)
    expect(isSignedInMarkerClearedEvent({ key: 'lv-events', newValue: null })).toBe(false)
  })
})

describe('createAuthSession', () => {
  it('records the marker and delivers the user on a 200 from /api/auth/me', async () => {
    const onUser = vi.fn()
    const onSignedOut = vi.fn()
    const onAuthResolved = vi.fn()
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ user: { id: 'u1', email: 'a@example.edu' } }))

    const session = createAuthSession({ fetchImpl, onUser, onSignedOut, onAuthResolved })
    await session.check()

    expect(hasSignedInMarker()).toBe(true)
    expect(localStorage.getItem(SIGNED_IN_MARKER_KEY)).toBe('1')
    expect(onUser).toHaveBeenCalledWith({ id: 'u1', email: 'a@example.edu' })
    expect(onSignedOut).not.toHaveBeenCalled()
    expect(onAuthResolved).toHaveBeenCalledTimes(1)
  })

  it('opens the dialog on 401 when the marker exists', async () => {
    setSignedInMarker()
    const onSignedOut = vi.fn()
    const onAuthResolved = vi.fn()
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ user: null }, 401))

    const session = createAuthSession({ fetchImpl, onSignedOut, onAuthResolved })
    await session.check()

    expect(onSignedOut).toHaveBeenCalledWith({ showDialog: true })
    expect(onAuthResolved).toHaveBeenCalledTimes(1)
  })

  it('does not open the dialog on 401 when the device never signed in', async () => {
    const onSignedOut = vi.fn()
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ user: null }, 401))

    const session = createAuthSession({ fetchImpl, onSignedOut })
    await session.check()

    expect(onSignedOut).toHaveBeenCalledWith({ showDialog: false })
  })

  it('does not open the dialog or clear the marker on network errors or 5xx responses', async () => {
    setSignedInMarker()
    const onSignedOut = vi.fn()
    const onAuthResolved = vi.fn()

    const netSession = createAuthSession({
      fetchImpl: vi.fn().mockRejectedValue(new TypeError('Failed to fetch')),
      onSignedOut,
      onAuthResolved,
    })
    await netSession.check()
    expect(onSignedOut).not.toHaveBeenCalled()
    expect(onAuthResolved).not.toHaveBeenCalled()
    expect(hasSignedInMarker()).toBe(true)

    const serverErrSession = createAuthSession({
      fetchImpl: vi.fn().mockResolvedValue(jsonResponse({ error: 'boom' }, 503)),
      onSignedOut,
      onAuthResolved,
    })
    await serverErrSession.check()
    expect(onSignedOut).not.toHaveBeenCalled()
    expect(onAuthResolved).not.toHaveBeenCalled()
    expect(hasSignedInMarker()).toBe(true)
  })

  it('does not open the dialog or trigger onSignedOut during deliberate sign-out', async () => {
    setSignedInMarker()
    const onSignedOut = vi.fn()
    const onDeliberateSignOut = vi.fn()
    const onAuthResolved = vi.fn()
    const session = createAuthSession({
      fetchImpl: vi.fn().mockResolvedValue(jsonResponse({ user: null }, 401)),
      onSignedOut,
      onDeliberateSignOut,
      onAuthResolved,
    })

    session.handleDeliberateSignOut()
    expect(hasSignedInMarker()).toBe(false)
    expect(session.isSignedOut()).toBe(true)
    expect(onDeliberateSignOut).toHaveBeenCalledTimes(1)
    expect(onSignedOut).not.toHaveBeenCalled()
    expect(onAuthResolved).not.toHaveBeenCalled()

    // Even if a racing /api/sync or /api/auth/me 401 arrives right after,
    // onSignedOut stays silent so the logout form is not unmounted mid-submit.
    session.handleSyncUnauthorized()
    await session.check({ force: true })
    expect(onSignedOut).not.toHaveBeenCalled()
    expect(hasSignedInMarker()).toBe(false)
  })

  it('invalidates an in-flight /api/auth/me on deliberate sign-out without firing onSignedOut', async () => {
    setSignedInMarker()
    const pendingAuthMe = makeDeferred()
    let capturedSignal = null
    const fetchImpl = vi.fn((_url, init) => {
      capturedSignal = init?.signal ?? null
      return pendingAuthMe.promise
    })
    const onUser = vi.fn()
    const onSignedOut = vi.fn()
    const onDeliberateSignOut = vi.fn()
    const swController = { postMessage: vi.fn() }

    const session = createAuthSession({ fetchImpl, onUser, onSignedOut, onDeliberateSignOut })
    const checkPromise = session.check()

    performDeliberateSignOut(session, { swController })
    expect(capturedSignal?.aborted).toBe(true)
    expect(hasSignedInMarker()).toBe(false)
    expect(swController.postMessage).toHaveBeenCalledWith({ type: 'clear-shell' })
    expect(onDeliberateSignOut).toHaveBeenCalledTimes(1)
    expect(onSignedOut).not.toHaveBeenCalled()

    pendingAuthMe.resolve(jsonResponse({ user: { id: 'u1', email: 'a@example.edu' } }))
    await checkPromise

    expect(onUser).not.toHaveBeenCalled()
    expect(hasSignedInMarker()).toBe(false)
    expect(session.isSignedOut()).toBe(true)
  })

  it('suppresses the dialog on cross-tab sign-out even if /api/sync answers 401 right after', () => {
    setSignedInMarker()
    const onSignedOut = vi.fn()
    const session = createAuthSession({ onSignedOut })

    // Simulate the other tab clearing localStorage before its storage event arrives.
    clearSignedInMarker()
    session.handleSyncUnauthorized()
    expect(onSignedOut).toHaveBeenLastCalledWith({ showDialog: false })

    // And simulate the storage event arriving while signed in.
    setSignedInMarker()
    session.handleCrossTabSignOut()
    expect(onSignedOut).toHaveBeenLastCalledWith({ showDialog: false })
  })

  it('keeps the dialog suppressed after dismiss until the next app open', async () => {
    setSignedInMarker()
    const onSignedOut = vi.fn()
    let clock = 1000
    const session = createAuthSession({
      now: () => clock,
      resumeMinGapMs: 20_000,
      fetchImpl: vi.fn().mockResolvedValue(jsonResponse({ user: null }, 401)),
      onSignedOut,
    })

    await session.check()
    expect(onSignedOut).toHaveBeenLastCalledWith({ showDialog: true })

    session.dismiss()
    clock += 60_000
    await session.check()
    expect(onSignedOut).toHaveBeenLastCalledWith({ showDialog: false })

    session.handleSyncUnauthorized()
    expect(onSignedOut).toHaveBeenLastCalledWith({ showDialog: false })
  })

  it('runs a fresh /api/auth/me check on resume once the min gap passes', async () => {
    setSignedInMarker()
    let clock = 1000
    const onUser = vi.fn()
    const onSignedOut = vi.fn()
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ user: { id: 'u1', email: 'a@example.edu' } }))
      .mockResolvedValueOnce(jsonResponse({ user: null }, 401))

    const session = createAuthSession({
      fetchImpl,
      now: () => clock,
      resumeMinGapMs: 20_000,
      onUser,
      onSignedOut,
    })

    await session.check()
    expect(onUser).toHaveBeenCalledTimes(1)

    // Too soon: skipped.
    clock += 5_000
    await session.check()
    expect(fetchImpl).toHaveBeenCalledTimes(1)

    // After the gap: re-checks and catches the expired session.
    clock += 20_000
    await session.check()
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(onSignedOut).toHaveBeenCalledWith({ showDialog: true })
  })

  it('invalidates an in-flight /api/auth/me when /api/sync returns 401 so a late 200 cannot close the dialog or restart polling', async () => {
    setSignedInMarker()
    const pendingAuthMe = makeDeferred()
    let capturedSignal = null
    const fetchImpl = vi.fn((_url, init) => {
      capturedSignal = init?.signal ?? null
      return pendingAuthMe.promise
    })

    const onUser = vi.fn()
    const onSignedOut = vi.fn()
    const onAuthResolved = vi.fn()
    const session = createAuthSession({ fetchImpl, onUser, onSignedOut, onAuthResolved })

    // 1. Start /api/auth/me (still in flight).
    const checkPromise = session.check()
    expect(fetchImpl).toHaveBeenCalledTimes(1)

    // 2. /api/sync answers 401 before /api/auth/me resolves.
    session.handleSyncUnauthorized()
    expect(capturedSignal?.aborted).toBe(true)
    expect(session.isSignedOut()).toBe(true)
    expect(onSignedOut).toHaveBeenCalledTimes(1)
    expect(onSignedOut).toHaveBeenCalledWith({ showDialog: true })

    // 3. The earlier /api/auth/me resolves late with 200 (even ignoring abort).
    pendingAuthMe.resolve(jsonResponse({ user: { id: 'u1', email: 'a@example.edu' } }))
    await checkPromise

    expect(onUser).not.toHaveBeenCalled()
    expect(session.isSignedOut()).toBe(true)
    expect(onAuthResolved).toHaveBeenCalledTimes(1)
  })

  it('drops a late /api/auth/me JSON body if /api/sync returns 401 while parsing the 200', async () => {
    setSignedInMarker()
    const pendingJson = makeDeferred()
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => pendingJson.promise,
    })

    const onUser = vi.fn()
    const onSignedOut = vi.fn()
    const session = createAuthSession({ fetchImpl, onUser, onSignedOut })

    const checkPromise = session.check()
    await Promise.resolve() // let fetch resolve and enter res.json()
    await Promise.resolve()

    session.handleSyncUnauthorized()
    pendingJson.resolve({ user: { id: 'u1', email: 'a@example.edu' } })
    await checkPromise

    expect(onUser).not.toHaveBeenCalled()
    expect(session.isSignedOut()).toBe(true)
    expect(onSignedOut).toHaveBeenCalledWith({ showDialog: true })
  })

  it('invalidates an in-flight /api/auth/me on cross-tab sign-out so a late 200 cannot rewrite the marker', async () => {
    setSignedInMarker()
    const pendingAuthMe = makeDeferred()
    const fetchImpl = vi.fn().mockReturnValue(pendingAuthMe.promise)
    const onUser = vi.fn()
    const onSignedOut = vi.fn()

    const session = createAuthSession({ fetchImpl, onUser, onSignedOut })
    const checkPromise = session.check()

    clearSignedInMarker()
    session.handleCrossTabSignOut()

    pendingAuthMe.resolve(jsonResponse({ user: { id: 'u1', email: 'a@example.edu' } }))
    await checkPromise

    expect(onUser).not.toHaveBeenCalled()
    expect(hasSignedInMarker()).toBe(false)
    expect(onSignedOut).toHaveBeenCalledWith({ showDialog: false })
  })
})
