import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { contrastRatio, normalizeHex } from '../src/design/contrast';
import {
  component,
  type SemanticToken,
  semanticColor,
  type Theme,
  tokens,
} from '../src/design/tokens';

const AA_TEXT = 4.5;
const AA_NON_TEXT = 3;
const THEMES: Theme[] = ['dark', 'light'];

interface Pair {
  theme: Theme;
  fg: SemanticToken;
  bg: SemanticToken;
  min: number;
}

const pair = (
  theme: Theme,
  fg: SemanticToken,
  bg: SemanticToken,
  min = AA_TEXT,
): Pair => ({ theme, fg, bg, min });

const TEXT_PAIRS: Pair[] = THEMES.flatMap((theme) => [
  pair(theme, 'textPrimary', 'bgCanvas'),
  pair(theme, 'textMuted', 'bgCanvas'),
  pair(theme, 'textPrimary', 'bgSurface'),
  pair(theme, 'textMuted', 'bgSurface'),
  pair(theme, 'textPrimary', 'bgElevated'),
  pair(theme, 'textMuted', 'bgElevated'),
  pair(theme, 'actionPrimaryFg', 'actionPrimaryBg'),
  pair(theme, 'actionSecondaryFg', 'actionSecondaryBg'),
  pair(theme, 'actionGhostFg', 'bgCanvas'),
  pair(theme, 'successFg', 'successBg'),
  pair(theme, 'dangerFg', 'dangerBg'),
  pair(theme, 'warningFg', 'warningBg'),
  pair(theme, 'badgeNeutralFg', 'badgeNeutralBg'),
  pair(theme, 'badgeInfoFg', 'badgeInfoBg'),
  pair(theme, 'link', 'bgCanvas'),
  pair(theme, 'link', 'bgSurface'),
  pair(theme, 'linkVisited', 'bgCanvas'),
  pair(theme, 'linkVisited', 'bgSurface'),
  pair(theme, 'tooltipFg', 'tooltipBg'),
  pair(theme, 'dangerAccent', 'bgCanvas'),
  pair(theme, 'dangerAccent', 'bgSurface'),
]);

const NON_TEXT_PAIRS: Pair[] = THEMES.flatMap((theme) => [
  pair(theme, 'borderControl', 'bgCanvas', AA_NON_TEXT),
  pair(theme, 'borderControl', 'bgSurface', AA_NON_TEXT),
  pair(theme, 'borderControl', 'bgElevated', AA_NON_TEXT),
  pair(theme, 'warningAccent', 'bgCanvas', AA_NON_TEXT),
  pair(theme, 'warningAccent', 'bgSurface', AA_NON_TEXT),
  pair(theme, 'warningAccent', 'bgElevated', AA_NON_TEXT),
  pair(theme, 'successAccent', 'bgCanvas', AA_NON_TEXT),
  pair(theme, 'successAccent', 'bgSurface', AA_NON_TEXT),
  pair(theme, 'successAccent', 'bgElevated', AA_NON_TEXT),
  pair(theme, 'dangerAccent', 'bgCanvas', AA_NON_TEXT),
  pair(theme, 'dangerAccent', 'bgSurface', AA_NON_TEXT),
  pair(theme, 'dangerAccent', 'bgElevated', AA_NON_TEXT),
  pair(theme, 'link', 'bgElevated', AA_NON_TEXT),
]);

const FOCUS_SURFACES: SemanticToken[] = [
  'bgCanvas',
  'bgSurface',
  'bgElevated',
  'actionPrimaryBg',
  'actionSecondaryBg',
  'successBg',
  'dangerBg',
  'warningBg',
];

// Tokens intentionally outside a contrast pair, with the reason documented in 04.1.
const EXEMPT = new Set<SemanticToken>([
  'borderSubtle', // decorative separators and static card borders only
  'textDisabled', // disabled states are exempt from WCAG contrast
  'disabledFg',
  'disabledBg',
  'focusRing', // covered by the two-tone focus matrix
  'focusRingHalo',
  'overlayScrim', // translucent overlay, never text
]);

const ratio = (theme: Theme, fg: SemanticToken, bg: SemanticToken): number =>
  contrastRatio(semanticColor(theme, fg), semanticColor(theme, bg));

describe('design tokens', () => {
  it('defines the same semantic tokens in both themes', () => {
    expect(Object.keys(tokens.color.semantic.light).sort()).toEqual(
      Object.keys(tokens.color.semantic.dark).sort(),
    );
  });

  it('every semantic token references an existing primitive', () => {
    for (const theme of THEMES) {
      for (const [name, primitive] of Object.entries(
        tokens.color.semantic[theme],
      )) {
        expect(
          tokens.color.primitive,
          `${theme}.${name} → ${primitive}`,
        ).toHaveProperty(primitive);
      }
    }
  });

  it('covers every semantic token with a contrast pair or an exemption', () => {
    const covered = new Set<SemanticToken>([
      ...TEXT_PAIRS.flatMap((p) => [p.fg, p.bg]),
      ...NON_TEXT_PAIRS.flatMap((p) => [p.fg, p.bg]),
      ...FOCUS_SURFACES,
      ...EXEMPT,
    ]);
    for (const token of Object.keys(
      tokens.color.semantic.dark,
    ) as SemanticToken[]) {
      expect(
        covered.has(token),
        `token ${token} has no contrast coverage`,
      ).toBe(true);
    }
  });

  it('meets WCAG 2.2 AA contrast for text pairs', () => {
    for (const { theme, fg, bg, min } of TEXT_PAIRS) {
      const value = ratio(theme, fg, bg);
      expect(
        value,
        `${theme}: ${fg} on ${bg} = ${value.toFixed(2)}`,
      ).toBeGreaterThanOrEqual(min);
    }
  });

  it('meets WCAG 2.2 AA contrast for non-text pairs', () => {
    for (const { theme, fg, bg, min } of NON_TEXT_PAIRS) {
      const value = ratio(theme, fg, bg);
      expect(
        value,
        `${theme}: ${fg} on ${bg} = ${value.toFixed(2)}`,
      ).toBeGreaterThanOrEqual(min);
    }
  });

  it('keeps at least one focus ring visible on every surface', () => {
    for (const theme of THEMES) {
      for (const surface of FOCUS_SURFACES) {
        const ring = ratio(theme, 'focusRing', surface);
        const halo = ratio(theme, 'focusRingHalo', surface);
        expect(
          Math.max(ring, halo),
          `${theme} on ${surface}: ring ${ring.toFixed(2)}, halo ${halo.toFixed(2)}`,
        ).toBeGreaterThanOrEqual(AA_NON_TEXT);
      }
    }
  });

  it('component aliases point to semantic tokens in every theme', () => {
    for (const [name, roles] of Object.entries(component)) {
      for (const [role, token] of Object.entries(roles)) {
        for (const theme of THEMES) {
          expect(
            tokens.color.semantic[theme],
            `${name}.${role}`,
          ).toHaveProperty(token);
        }
      }
    }
  });

  it('keeps spacing on an integer 4px progression', () => {
    for (const [step, value] of Object.entries(tokens.space)) {
      const n = Number(step);
      expect(Number.isInteger(n), `space.${step} must be an integer step`).toBe(
        true,
      );
      expect(value, `space.${step}`).toBe(n === 0 ? '0' : `${n * 4}px`);
    }
  });

  it('orders the z-index scale by name', () => {
    const z = tokens.zIndex;
    expect(z.base).toBeLessThan(z.dropdown);
    expect(z.dropdown).toBeLessThan(z.sticky);
    expect(z.sticky).toBeLessThan(z.overlay);
    expect(z.overlay).toBeLessThan(z.modal);
    expect(z.modal).toBeLessThan(z.toast);
  });

  it('orders typography sizes and breakpoints', () => {
    const sizes = Object.values(tokens.font.size).map((value) =>
      Number.parseFloat(value),
    );
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    const breakpoints = Object.values(tokens.breakpoint).map((value) =>
      Number.parseFloat(value),
    );
    expect(breakpoints).toEqual([...breakpoints].sort((a, b) => a - b));
  });

  it('defines a reduced-motion token', () => {
    expect(tokens.motion.reduced).toBe('0ms');
  });

  it('keeps every asset color inside the primitive palette', () => {
    const palette = new Set(
      Object.values(tokens.color.primitive).map((v) => v.toLowerCase()),
    );
    const assetsDir = fileURLToPath(
      new URL('../docs/design/assets/', import.meta.url),
    );
    const files = readdirSync(assetsDir).filter((file) =>
      file.endsWith('.svg'),
    );
    expect(files.length).toBeGreaterThanOrEqual(2);

    for (const file of files) {
      const svg = readFileSync(`${assetsDir}${file}`, 'utf8');
      const attributes = [
        ...svg.matchAll(/(?:fill|stroke|stop-color)="([^"]+)"/g),
      ].map((match) => match[1] as string);
      expect(
        attributes.length,
        `${file} should use color attributes`,
      ).toBeGreaterThan(0);
      for (const value of attributes) {
        if (value === 'none' || value.startsWith('url(')) continue;
        expect(value, `${file} attribute`).toMatch(/^#[0-9a-f]{3,6}$/i);
        expect(
          palette.has(normalizeHex(value).toLowerCase()),
          `${file}: ${value}`,
        ).toBe(true);
      }
    }

    const meta = readFileSync(
      fileURLToPath(new URL('../docs/design/meta.html', import.meta.url)),
      'utf8',
    );
    const metaColors = meta.match(/#[0-9a-f]{3,6}/gi) ?? [];
    expect(metaColors.length).toBeGreaterThan(0);
    for (const color of metaColors) {
      expect(
        palette.has(normalizeHex(color).toLowerCase()),
        `meta: ${color}`,
      ).toBe(true);
    }
  });

  it('rejects an unknown semantic token at runtime', () => {
    expect(() => semanticColor('dark', 'notAToken' as SemanticToken)).toThrow(
      /Unknown/,
    );
  });

  it('defaults the generated CSS to the dark theme', () => {
    const css = readFileSync(
      fileURLToPath(new URL('../src/design/tokens.css', import.meta.url)),
      'utf8',
    );
    const darkIndex = css.indexOf(':root {');
    const lightIndex = css.indexOf('[data-theme="light"]');
    expect(darkIndex).toBeGreaterThanOrEqual(0);
    expect(lightIndex).toBeGreaterThan(darkIndex);
    expect(css.slice(darkIndex, lightIndex)).toContain(
      '--color-bg-canvas: #020617;',
    );
    expect(css.slice(lightIndex)).toContain('--color-bg-canvas: #f8fafc;');
  });

  it('has no raw px values in consumer CSS', () => {
    const css = readFileSync(
      fileURLToPath(
        new URL('../prototypes/enrollment/styles.css', import.meta.url),
      ),
      'utf8',
    );
    // Breakpoints inside @media cannot use CSS custom properties, so they are
    // excluded; every declaration value must be tokenized.
    const declarations = css.replace(/@media[^{]+/g, '');
    const matches = declarations.match(/(?<![\w-])\d+(?:\.\d+)?px/g) ?? [];
    expect(matches).toEqual([]);
  });
});
