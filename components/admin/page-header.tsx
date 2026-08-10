import type { ReactNode } from "react"

export type PageHeaderProps = {
  /** The screen's <h1>. One per admin page. */
  title: string
  /** One or two lines explaining what the screen is for or how it's scoped. */
  description?: string
  /**
   * Right-aligned actions slot — buttons, links, an export control. Wraps
   * under the title below `sm` so it never squeezes the heading on a phone.
   */
  children?: ReactNode
}

/** Shared page heading for every /admin screen. */
export function PageHeader({ title, description, children }: PageHeaderProps) {
  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-medium text-balance">{title}</h1>
        {description ? (
          <p className="text-sm text-muted-foreground text-pretty">
            {description}
          </p>
        ) : null}
      </div>

      {children ? (
        <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">
          {children}
        </div>
      ) : null}
    </header>
  )
}
