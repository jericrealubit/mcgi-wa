"use client" // Error boundaries must be Client Components

/**
 * Last resort: an error thrown by the root layout itself, which app/error.tsx
 * sits inside and therefore cannot catch.
 *
 * Two constraints make this file look unlike the rest of the app, and both
 * come from Next:
 *
 *   1. It replaces the root layout, so it must render its own <html> and
 *      <body>.
 *   2. It does NOT receive globals.css, so Tailwind classes and the --wa-*
 *      tokens are unavailable here. Everything is inlined, including a
 *      prefers-color-scheme rule, because the app's theme class never
 *      reaches this document.
 *
 * Keep it dependency-free. Importing a component that itself throws would
 * take down the boundary meant to catch the failure.
 *
 * `metadata` exports are not supported in a Client Component, so the tab
 * title is set with React's <title>.
 */
export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string }
  retry: () => void
}) {
  return (
    <html lang="en-AU">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "2rem 1rem",
          fontFamily:
            "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
          background: "#ffffff",
          color: "#171717",
        }}
      >
        <title>Something went wrong · MCGI WA</title>

        <style>{`
          @media (prefers-color-scheme: dark) {
            body { background: #0a0a0a !important; color: #ededed !important; }
            .mcgi-muted { color: #a1a1a1 !important; }
            .mcgi-button { background: #ededed !important; color: #0a0a0a !important; }
          }
        `}</style>

        <main
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: "1.25rem",
            maxWidth: "28rem",
            textAlign: "center",
          }}
        >
          <p
            style={{
              margin: 0,
              fontSize: "0.75rem",
              letterSpacing: "0.18em",
              textTransform: "uppercase",
            }}
            className="mcgi-muted"
          >
            MCGI WA
          </p>

          <h1
            style={{
              margin: 0,
              fontSize: "1.5rem",
              fontWeight: 700,
              letterSpacing: "-0.01em",
            }}
          >
            Something went wrong
          </h1>

          <p
            style={{ margin: 0, fontSize: "0.875rem", lineHeight: 1.6 }}
            className="mcgi-muted"
          >
            The site failed to load. Trying again usually fixes it — if it keeps
            happening, let a group servant know.
          </p>

          <button
            type="button"
            onClick={() => retry()}
            className="mcgi-button"
            style={{
              appearance: "none",
              border: "none",
              borderRadius: "0.5rem",
              padding: "0.7rem 1.25rem",
              fontSize: "0.875rem",
              fontWeight: 500,
              cursor: "pointer",
              background: "#171717",
              color: "#ffffff",
            }}
          >
            Try again
          </button>

          {error.digest ? (
            <p
              style={{
                margin: 0,
                fontSize: "0.75rem",
                fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
              }}
              className="mcgi-muted"
            >
              Reference: {error.digest}
            </p>
          ) : null}
        </main>
      </body>
    </html>
  )
}
