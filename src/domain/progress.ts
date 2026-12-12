/**
 * Percent of approved mandatory gates.
 *
 * INV-11: the result is always within 0..100.
 * INV-12: adding an approved gate never decreases the result.
 */
export function progressPercent(approved: number, mandatory: number): number {
  if (!Number.isFinite(mandatory) || mandatory <= 0) return 100;
  const safeApproved = Number.isFinite(approved) ? Math.max(0, approved) : 0;
  // Integer math: (29/100)*100 floors to 28 in floating point.
  const bounded = Math.min(safeApproved, mandatory);
  return Math.max(0, Math.min(100, Math.floor((bounded * 100) / mandatory)));
}
