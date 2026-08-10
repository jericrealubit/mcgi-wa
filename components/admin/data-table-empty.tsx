import type { ReactNode } from "react"

import { TableCell, TableRow } from "@/components/ui/table"

export type DataTableEmptyProps = {
  /** One short line: "No registrations yet". */
  title: string
  /** Why it's empty, or what to do about it. */
  description?: string
  /** Optional action — "Clear filters", "Create an event". */
  children?: ReactNode
  /**
   * Number of columns in the surrounding table.
   *
   * Pass it to render as a full-width row inside `<TableBody>` (a bare <div>
   * there is invalid HTML and the browser hoists it out of the table). Omit it
   * for a standalone dashed block outside a table.
   */
  colSpan?: number
}

/** Shared empty state for every admin list and table. */
export function DataTableEmpty({
  title,
  description,
  children,
  colSpan,
}: DataTableEmptyProps) {
  const body = (
    <div className="flex flex-col items-center justify-center gap-1 px-6 py-10 text-center">
      <p className="text-sm font-medium">{title}</p>
      {description ? (
        <p className="max-w-sm text-sm text-muted-foreground text-pretty">
          {description}
        </p>
      ) : null}
      {children ? (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          {children}
        </div>
      ) : null}
    </div>
  )

  if (colSpan === undefined) {
    return <div className="rounded-xl border border-dashed">{body}</div>
  }

  return (
    <TableRow className="border-0 hover:bg-transparent">
      <TableCell colSpan={colSpan} className="p-0 whitespace-normal">
        {body}
      </TableCell>
    </TableRow>
  )
}
