import { AdminNav } from "@/components/admin/admin-nav"
import { Toaster } from "@/components/ui/sonner"
import { requireStaff } from "@/lib/auth"

export const metadata = { title: "Admin" }

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  // The real gate for everything under /admin. proxy.ts also redirects
  // unauthenticated /admin requests, but that only looks at a cookie and never
  // reads a role — it is UX. This runs on the server on every request, and RLS
  // in Postgres backs it up for anything that slips past.
  const { profile } = await requireStaff()

  const name =
    [profile.first_name, profile.last_name].filter(Boolean).join(" ").trim() ||
    profile.email ||
    "Staff"

  return (
    // The root layout owns <html>/<body> with `min-h-full flex flex-col`, so
    // this is a flex child, not a page shell.
    <div className="flex-1 bg-muted/30">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:flex-row sm:gap-10 sm:py-10">
        <AdminNav role={profile.role} name={name} />
        <main className="min-w-0 flex-1">{children}</main>
      </div>
      <Toaster />
    </div>
  )
}
