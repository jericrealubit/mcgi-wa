"use client"

import { useSyncExternalStore } from "react"

const THRESHOLD = 8

/**
 * True once the page has scrolled past a small threshold — used to give the
 * sticky header more elevation once there is content passing behind it.
 *
 * useSyncExternalStore rather than useEffect+useState for the same reason as
 * useMounted: scroll position is unknowable on the server, and this avoids
 * `react-hooks/set-state-in-effect`. It also means a reload mid-scroll (e.g.
 * back-forward cache) reads correctly on first paint instead of waiting for a
 * scroll event, since getSnapshot is read directly rather than corrected in
 * an effect body.
 */
function subscribe(callback: () => void) {
  window.addEventListener("scroll", callback, { passive: true })
  return () => window.removeEventListener("scroll", callback)
}

function getSnapshot() {
  return window.scrollY > THRESHOLD
}

function getServerSnapshot() {
  return false
}

export function useScrolled(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
