/**
 * Best-effort detection of in-app / embedded browsers.
 *
 * Google refuses OAuth inside embedded webviews with `disallowed_useragent`,
 * and members open our links from Messenger, Viber, and Facebook constantly.
 * When we detect one we lead with the code fallback and tell them to open the
 * page in a real browser, rather than letting them tap a Google button that
 * will only error.
 *
 * This is a heuristic, not a guarantee — user-agent strings lie and change.
 * Treat a false negative (missing a webview) as the acceptable failure: the
 * Google attempt then just errors, which we also handle. Chrome Custom Tabs
 * report as normal Chrome and are fine, so we deliberately do not block them.
 */

const EMBEDDED_UA_MARKERS = [
  "FBAN", // Facebook app
  "FBAV", // Facebook app
  "FB_IAB", // Facebook in-app browser
  "Instagram",
  "Line/",
  "Viber",
  "MicroMessenger", // WeChat
  "Messenger",
  "Twitter",
  "TikTok",
  "Snapchat",
  "GSA/", // Google Search app webview
] as const

export function isEmbeddedBrowser(
  userAgent: string | null | undefined
): boolean {
  if (!userAgent) return false
  const ua = userAgent.toLowerCase()
  return EMBEDDED_UA_MARKERS.some((marker) => ua.includes(marker.toLowerCase()))
}
