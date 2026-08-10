/**
 * RFC 4180 CSV serialisation for admin exports.
 *
 * Deliberately dependency-free and synchronous: the only caller is a Route
 * Handler that already holds the rows in memory, and a spreadsheet export is
 * not worth a parser library.
 */

/** Everything a cell may hold. Dates and enums are formatted by the caller. */
export type CsvValue = string | number | boolean | null

export type CsvRow = Record<string, CsvValue>

export type CsvHeader<Row extends CsvRow = CsvRow> = {
  /** Property on the row object. */
  key: keyof Row & string
  /** Column heading a person reads in Excel. */
  label: string
}

/**
 * Excel and Google Sheets read a BOM as "this file is UTF-8". Without it they
 * fall back to the machine's legacy code page and names with accents or
 * Tagalog diacritics arrive mangled.
 */
const BOM = "\uFEFF"

/** RFC 4180 §2.1: records are terminated by CRLF, not LF. */
const EOL = "\r\n"

/**
 * A cell starting with one of these is evaluated as a formula on open, which
 * is CSV injection: a member who sets their name to
 * `=HYPERLINK("http://evil","click")` — or worse, a `=cmd|...` DDE payload —
 * gets it executed on the reviewing staff member's machine. Prefixing an
 * apostrophe forces the spreadsheet to treat the cell as literal text.
 *
 * Space, tab and CR are included because leading whitespace is stripped before
 * the formula check runs in some spreadsheet apps, which would re-expose `=`.
 */
const FORMULA_TRIGGER = /^[=+\-@\t\r ]/

/** RFC 4180 §2.6/§2.7, plus leading/trailing spaces that a reader would eat. */
function needsQuoting(text: string): boolean {
  return /[",\r\n]/.test(text) || text !== text.trim()
}

function stringify(value: CsvValue): string {
  if (value === null) return ""
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : ""
  if (typeof value === "boolean") return value ? "true" : "false"
  return value
}

function escapeCell(value: CsvValue): string {
  let text = stringify(value)

  // Only strings are guarded. A JS number can't carry a formula payload, and
  // prefixing one would turn a legitimate -5 into the text '-5.
  if (typeof value === "string" && FORMULA_TRIGGER.test(text)) {
    text = `'${text}`
  }

  if (needsQuoting(text)) {
    text = `"${text.replaceAll('"', '""')}"`
  }

  return text
}

/**
 * Serialise `rows` to a CSV document, one column per entry in `headers`.
 *
 * `headers` drives both the order and the selection — a property present on a
 * row but absent from `headers` is not exported, so adding a column to a query
 * never silently leaks it into a download.
 */
export function toCsv<Row extends CsvRow>(
  rows: readonly Row[],
  headers: readonly CsvHeader<Row>[]
): string {
  const lines = [headers.map((header) => escapeCell(header.label)).join(",")]

  for (const row of rows) {
    lines.push(headers.map((header) => escapeCell(row[header.key] ?? null)).join(","))
  }

  return `${BOM}${lines.join(EOL)}${EOL}`
}
