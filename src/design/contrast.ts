/**
 * WCAG 2.x contrast utilities.
 * Relative luminance: https://www.w3.org/TR/WCAG21/#dfn-relative-luminance
 */

const channel = (value: number): number => {
  const c = value / 255;
  // WCAG 2.1/2.2 threshold (0.04045), not the legacy 2.0 value.
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** Accepts #rgb or #rrggbb. Alpha colors are rejected: composite them first. */
export function normalizeHex(hex: string): string {
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(hex);
  if (short?.[1] && short[2] && short[3]) {
    return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  }
  const long = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!long?.[1])
    throw new Error(`Invalid hex color (expected #rgb or #rrggbb): ${hex}`);
  return `#${long[1]}`;
}

export function luminance(hex: string): number {
  const normalized = normalizeHex(hex);
  const value = Number.parseInt(normalized.slice(1), 16);
  const r = (value >> 16) & 0xff;
  const g = (value >> 8) & 0xff;
  const b = value & 0xff;
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(a: string, b: string): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort(
    (x, y) => y - x,
  ) as [number, number];
  return (lighter + 0.05) / (darker + 0.05);
}
