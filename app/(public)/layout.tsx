import { SiteFooter } from "@/components/site/site-footer"
import { SiteHeader } from "@/components/site/site-header"

/**
 * Chrome for every public page, including the registration flow already living
 * under this route group. Giving /register/[slug] a header is deliberate: it
 * was previously a dead end, so a member who opened the wrong event QR had
 * nowhere to go but the back button.
 *
 * The root layout owns <html>/<body> and sets `min-h-full flex flex-col`, so
 * this only has to fill the space between the header and the footer.
 */
export default function PublicLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <SiteHeader />
      {children}
      <SiteFooter />
    </>
  )
}
