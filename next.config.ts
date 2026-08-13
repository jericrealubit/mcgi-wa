import type { NextConfig } from "next";

/**
 * Canonical host is mcgi.au (spec §4.6). Auth cookies are host-scoped, so
 * serving on more than one host splits sessions — a member signed in on
 * www.mcgi.au is signed out on mcgi.au. These redirects collapse every other
 * host onto the apex.
 *
 * This lives in `redirects()` rather than `proxy.ts` on purpose: the proxy
 * matcher excludes `/api/*`, but a redirect here covers every path, so no
 * request can ever be served from a non-canonical host. `permanent: true`
 * emits a 308, which preserves the method and the full path + query.
 *
 * The host list is explicit rather than derived from NEXT_PUBLIC_SITE_URL:
 * `redirects()` is evaluated at build time, and the set of stale hosts to
 * retire (the www variant and the old Vercel domain) is known and small.
 */
const CANONICAL_ORIGIN = "https://mcgi.au";
const NON_CANONICAL_HOSTS = ["www.mcgi.au", "mcgi-wa.vercel.app"];

const nextConfig: NextConfig = {
  async redirects() {
    return NON_CANONICAL_HOSTS.map((host) => ({
      source: "/:path*",
      has: [{ type: "host" as const, value: host }],
      destination: `${CANONICAL_ORIGIN}/:path*`,
      permanent: true,
    }));
  },
};

export default nextConfig;
