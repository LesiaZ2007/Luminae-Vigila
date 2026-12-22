'use client'

import { useEffect, useRef } from 'react'
import Dialog, { useDialogExit } from '@/components/Dialog'
import { GoogleLogo } from '@/components/GoogleCalendarSettings'

const TITLE_ID = 'signed-out-title'
const DESC_ID  = 'signed-out-desc'

/**
 * Shown when a device that was previously signed in gets a 401 from
 * `/api/auth/me` or `/api/sync`.
 *
 * Uses a plain same-window link to `/api/auth/google?next=/` rather than a
 * popup window, so mobile browsers and installed web apps complete the sign-in
 * and reload back into the planner with its cloud merge and Google Calendar sync.
 *
 * Dismissing with "Not now", Escape, or the backdrop leaves all local data and
 * unsynced edits untouched.
 */
export default function SignedOutDialog({ onDismiss }) {
  const [closing, close] = useDialogExit(onDismiss)
  const signInRef = useRef(null)

  // React does not apply autoFocus to anchor elements, so focus the primary
  // same-window sign-in link explicitly once the dialog mounts.
  useEffect(() => {
    signInRef.current?.focus({ preventScroll: true })
  }, [])

  return (
    <Dialog
      role="alertdialog"
      labelledBy={TITLE_ID}
      describedBy={DESC_ID}
      closing={closing}
      onClose={close}
      panelStyle={{
        width: 'min(360px, 100%)',
        borderRadius: 16,
        padding: '24px 20px 18px',
        boxSizing: 'border-box',
        userSelect: 'none',
        caretColor: 'transparent',
      }}
    >
      <h2
        id={TITLE_ID}
        style={{
          fontSize: '1.02rem',
          fontWeight: 700,
          color: 'var(--text)',
          margin: '0 0 8px',
          lineHeight: 1.3,
        }}
      >
        You&apos;ve been signed out
      </h2>
      <p
        id={DESC_ID}
        style={{
          fontSize: '0.84rem',
          color: 'var(--text-2)',
          margin: '0 0 20px',
          lineHeight: 1.5,
        }}
      >
        Your saved events may be out of date. Sign back in to resync your
        calendar. Local data and unsynced edits on this device are safe.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <a
          ref={signInRef}
          href="/api/auth/google?next=/"
          className="btn-primary"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            width: '100%',
            padding: '11px 16px',
            borderRadius: 10,
            textDecoration: 'none',
            fontSize: '0.88rem',
            fontWeight: 700,
            boxSizing: 'border-box',
            cursor: 'pointer',
          }}
        >
          <span
            aria-hidden="true"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 22,
              height: 22,
              borderRadius: 999,
              background: '#fff',
              flexShrink: 0,
            }}
          >
            <GoogleLogo size={14} />
          </span>
          Sign in with Google
        </a>
        <button
          type="button"
          onClick={close}
          className="btn-ghost"
          style={{
            width: '100%',
            padding: '10px 16px',
            borderRadius: 10,
            fontSize: '0.84rem',
            fontWeight: 600,
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          Not now
        </button>
      </div>
    </Dialog>
  )
}
