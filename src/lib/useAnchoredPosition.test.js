// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { act, createElement, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import useAnchoredPosition from './useAnchoredPosition'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

/** An element with a natural height, a cap, and layout numbers that follow from them. */
function fakePopover(natural, { innerScroll = false } = {}) {
  const el = document.createElement('div')
  let cap = Infinity
  const shown = () => Math.min(natural, cap)
  const def = (target, props) => Object.entries(props).forEach(([k, get]) => Object.defineProperty(target, k, { get, configurable: true }))
  def(el, { offsetHeight: shown, clientHeight: shown, scrollHeight: innerScroll ? shown : () => natural })
  if (innerScroll) {
    const body = document.createElement('div')
    body.setAttribute('data-popover-scroll', '')
    def(body, { clientHeight: () => shown() - 40, scrollHeight: () => natural - 40 })
    el.append(body)
  }
  return { el, setCap: v => { cap = v ?? Infinity } }
}

describe('useAnchoredPosition', () => {
  // The trigger sits mid-screen in a short window, so the popover fits neither side.
  for (const innerScroll of [false, true]) {
    it(`keeps its cap once capped (${innerScroll ? 'body scrolls' : 'popover scrolls'})`, () => {
      window.innerHeight = 390
      const trigger = document.createElement('button')
      trigger.getBoundingClientRect = () => ({ top: 200, bottom: 240, left: 20, right: 220, width: 200, height: 40 })
      const { el, setCap } = fakePopover(360, { innerScroll })
      let pos
      function Probe() {
        pos = useAnchoredPosition(true, useRef(trigger), useRef(el), { minWidth: 200 })
        return null
      }
      const root = createRoot(document.createElement('div'))
      act(() => root.render(createElement(Probe)))
      const first = pos.maxHeight
      expect(first).toBeGreaterThan(0)
      expect(first).toBeLessThan(360)
      // Rendered at the cap, measured again — as the ResizeObserver does.
      setCap(first)
      act(() => { window.dispatchEvent(new Event('resize')) })
      expect(pos.maxHeight).toBe(first)
      act(() => root.unmount())
    })
  }
})
