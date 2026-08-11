import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

/**
 * Session refresh only.
 *
 * Next 16 renamed `middleware` to `proxy`; the docs warn that this file may be
 * deployed to a CDN ahead of the app, so it must not rely on shared modules —
 * hence `process.env` here instead of `@/lib/env`, and no database reads.
 *
 * Supabase access tokens are short-lived. Without something touching
 * `getUser()` on each navigation the refresh token is never exchanged and
 * staff get logged out mid-shift. `getUser()` verifies the token with the auth
 * server and, when it refreshes, `setAll` writes the new cookies onto the
 * response we return.
 *
 * The unauthenticated redirect below is UX, NOT security. It only reads a
 * cookie — no role is checked here, and it cannot tell a member from an admin.
 * The real gates are requireStaff() in the /admin layout and requireRole() in
 * the /dashboard layout, backed by RLS in Postgres.
 */
export default async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => {
            request.cookies.set(name, value);
          });
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set(name, value, options);
          });
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const gated =
    request.nextUrl.pathname.startsWith("/admin") ||
    request.nextUrl.pathname.startsWith("/dashboard");

  if (!user && gated) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("next", request.nextUrl.pathname);
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Everything except:
     * - api            — /api/lookup and /api/register are anonymous, hold the
     *                    service-role key, and must never have their session
     *                    cookies touched
     * - _next/static   — build output
     * - _next/image    — image optimizer
     * - favicon.ico    — metadata file
     * - image files    — public/ assets
     */
    "/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico)$).*)",
  ],
};
