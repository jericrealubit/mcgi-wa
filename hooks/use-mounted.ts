"use client"

import { useSyncExternalStore } from "react"

/**
 * False on the server and during hydration, true from the first client render
 * onward.
 *
 * The reason this is not `useState(false)` + `useEffect(() => setMounted(true))`
 * is the same one written up in app/(admin)/admin/events/event-qr.tsx: setting
 * state in an effect body is what `react-hooks/set-state-in-effect` exists to
 * reject. useSyncExternalStore is the supported way to say "the server and the
 * client disagree about this, and that is fine" — React renders the server
 * snapshot during hydration and swaps on the next render, so the markup always
 * matches.
 *
 * Needed by anything whose correct output is unknowable on the server. The
 * theme is the case here: next-themes reads localStorage and the OS setting,
 * neither of which exists while rendering.
 */

/** Nothing to subscribe to — the value changes once and never again. */
function subscribe() {
  return () => {}
}

function getSnapshot() {
  return true
}

function getServerSnapshot() {
  return false
}

export function useMounted(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
