/**
 * Escapes a CSV cell and neutralizes spreadsheet formula injection
 * (`=`, `+`, `-`, `@`, tab, CR) so exported reports cannot execute formulas in Excel/Sheets.
 */
export function sanitizeCsvCell(value: unknown): string {
  const raw = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(raw.trimStart()) ? `'${raw}` : raw;
  if (safe.includes(",") || safe.includes('"') || safe.includes("\n") || safe.includes("\r")) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}
