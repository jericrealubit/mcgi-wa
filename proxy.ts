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
  // Recover a sign-in code that landed on the wrong path.
  //
  // Supabase silently ignores an emailRedirectTo that is not in its Redirect
  // URLs allow list and substitutes the project Site URL instead — no error,
  // no warning. Because the Site URL is a bare origin, the magic link arrives
  // as `/?code=...` and nothing handles it, so the member sees a broken page
  // and their one-time code is wasted.
  //
  // Forwarding it to the real callback makes the link work regardless of which
  // path Supabase decided to send it to. This is a safety net, NOT the fix:
  // the Site URL and allow list still have to be correct, or the link goes to
  // the wrong host entirely and never reaches this code.
  const authCode = request.nextUrl.searchParams.get("code");

  if (authCode && request.nextUrl.pathname !== "/auth/callback") {
    const url = request.nextUrl.clone();
    // Keep the query string intact — `code` is needed, and `next` may be too.
    url.pathname = "/auth/callback";
    return NextResponse.redirect(url);
  }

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
