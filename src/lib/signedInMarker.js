/**
 * Tracks whether this device has been signed in before, without storing any
 * token, user id, or email address.
 *
 * The marker is what separates an expired session (show the "You've been
 * signed out" dialog) from a first-time visitor or a deliberate sign-out
 * (never show it).
 */
export const SIGNED_IN_MARKER_KEY = 'lv-was-signed-in'
const MARKER_VALUE = '1'

/** Returns true if this device recorded a previous sign-in. */
export function hasSignedInMarker() {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(SIGNED_IN_MARKER_KEY) === MARKER_VALUE
  } catch {
    return false
  }
}

/** Records that this device has been signed in. Holds no token or email. */
export function setSignedInMarker() {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(SIGNED_IN_MARKER_KEY, MARKER_VALUE)
  } catch {}
}

/** Clears the marker on deliberate sign-out so no signed-out prompt appears. */
export function clearSignedInMarker() {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(SIGNED_IN_MARKER_KEY)
  } catch {}
}

/**
 * Returns true when a cross-tab `storage` event cleared the sign-in marker
 * (either removing the key directly or clearing localStorage).
 */
export function isSignedInMarkerClearedEvent(event) {
  if (!event) return false
  return event.key === null || (event.key === SIGNED_IN_MARKER_KEY && event.newValue !== MARKER_VALUE)
}

/**
 * Performs client-side cleanup during a logout form's `onSubmit` without
 * triggering React state updates that would unmount the form before the
 * browser dispatches `POST /api/auth/logout`.
 */
export function performDeliberateSignOut(session, {
  clearMarker = clearSignedInMarker,
  swController = typeof navigator !== 'undefined' ? navigator.serviceWorker?.controller : null,
} = {}) {
  clearMarker()
  session?.handleDeliberateSignOut()
  swController?.postMessage({ type: 'clear-shell' })
}

/**
 * Coordinates `/api/auth/me` checks with `/api/sync` 401 handling and cross-tab
 * sign-out.
 *
 * Every `/api/auth/me` call captures a sequence number. When `/api/sync`
 * answers 401 (or another tab deliberately signs out), the sequence number
 * advances and any in-flight request is aborted, so a late 200 cannot rewrite
 * the marker, close the dialog, or restart polling.
 */
export function createAuthSession({
  fetchImpl = (...args) => fetch(...args),
  now = () => Date.now(),
  resumeMinGapMs = 20_000,
  hasMarker = hasSignedInMarker,
  setMarker = setSignedInMarker,
  clearMarker = clearSignedInMarker,
  onUser,
  onSignedOut,
  onDeliberateSignOut,
  onAuthResolved,
} = {}) {
  let seq = 0
  let inFlight = false
  let controller = null
  let answered = false
  let lastCheckedAt = 0
  let signedOut = false
  let dismissed = false
  let deliberateSignOut = false

  function invalidateInFlight() {
    seq += 1
    if (controller) {
      try { controller.abort() } catch {}
      controller = null
    }
    inFlight = false
  }

  function handleUnauthorized({ allowDialog = true } = {}) {
    invalidateInFlight()
    answered = true
    lastCheckedAt = now()
    signedOut = true
    if (deliberateSignOut) {
      onDeliberateSignOut?.()
      return
    }
    onSignedOut?.({ showDialog: allowDialog && hasMarker() && !dismissed })
    onAuthResolved?.()
  }

  function check({ force = false } = {}) {
    if (inFlight) return Promise.resolve(null)
    if (!force && answered && now() - lastCheckedAt < resumeMinGapMs) {
      return Promise.resolve(null)
    }

    const reqSeq = ++seq
    const reqController = typeof AbortController !== 'undefined' ? new AbortController() : null
    controller = reqController
    inFlight = true

    const init = reqController ? { signal: reqController.signal } : undefined

    let request
    try {
      request = Promise.resolve(fetchImpl('/api/auth/me', init))
    } catch {
      if (reqSeq === seq) {
        inFlight = false
        if (controller === reqController) controller = null
      }
      return Promise.resolve(null)
    }

    return request
      .then(async res => {
        if (reqSeq !== seq) return null
        if (res.status === 401) {
          handleUnauthorized({ allowDialog: true })
          return { status: 401 }
        }
        if (res.status >= 500 || !res.ok) return null

        const data = await res.json()
        if (reqSeq !== seq) return null

        answered = true
        lastCheckedAt = now()

        if (data?.user) {
          signedOut = false
          dismissed = false
          deliberateSignOut = false
          setMarker()
          onUser?.(data.user)
        }
        onAuthResolved?.()
        return { status: res.status, user: data?.user ?? null }
      })
      .catch(() => null)
      .finally(() => {
        if (reqSeq === seq) {
          inFlight = false
          if (controller === reqController) controller = null
        }
      })
  }

  return {
    check,
    handleSyncUnauthorized() {
      handleUnauthorized({ allowDialog: true })
    },
    handleCrossTabSignOut() {
      deliberateSignOut = false
      handleUnauthorized({ allowDialog: false })
    },
    handleDeliberateSignOut() {
      clearMarker()
      deliberateSignOut = true
      invalidateInFlight()
      answered = true
      lastCheckedAt = now()
      signedOut = true
      // Intentionally does NOT call onSignedOut / onAuthResolved so the logout
      // form stays connected in the DOM until the browser submits the POST.
      onDeliberateSignOut?.()
    },
    dismiss() {
      dismissed = true
    },
    isSignedOut() {
      return signedOut
    },
    hasAnswered() {
      return answered
    },
  }
}
