import { z } from 'zod';
import tokens from './tokens.json' with { type: 'json' };

const hex = z.string().regex(/^#[0-9a-f]{6}$/i);

const tokensSchema = z
  .object({
    color: z.object({
      primitive: z.record(z.string(), hex),
      semantic: z.record(z.string(), z.record(z.string(), z.string())),
    }),
    component: z.record(z.string(), z.record(z.string(), z.string())),
  })
  .passthrough();

const parsed = tokensSchema.parse(tokens);

// Every semantic alias must point to a real primitive, in every theme.
for (const [theme, aliases] of Object.entries(parsed.color.semantic)) {
  for (const [name, primitive] of Object.entries(aliases)) {
    if (!(primitive in parsed.color.primitive)) {
      throw new Error(
        `Unknown primitive color: ${theme}.${name} → ${primitive}`,
      );
    }
  }
}

// Every component role must point to a real semantic token in every theme.
for (const [component, roles] of Object.entries(parsed.component)) {
  for (const [role, token] of Object.entries(roles)) {
    for (const [theme, aliases] of Object.entries(parsed.color.semantic)) {
      if (!(token in aliases)) {
        throw new Error(
          `Unknown semantic token: component.${component}.${role} → ${token} (${theme})`,
        );
      }
    }
  }
}

export { tokens };

export type PrimitiveColor = keyof typeof tokens.color.primitive;
export type Theme = keyof typeof tokens.color.semantic;
export type SemanticToken = keyof typeof tokens.color.semantic.dark;

const themes: Theme[] = ['dark', 'light'];

/** Resolves a semantic color token for a theme to its primitive hex value. */
export function semanticColor(theme: Theme, token: SemanticToken): string {
  if (!themes.includes(theme)) throw new Error(`Unknown theme: ${theme}`);
  // JSON values are widened to string by the compiler. The schema above and
  // the parity check below guarantee this is a valid primitive key at runtime,
  // while `Theme` and `SemanticToken` keep typos out at compile time.
  const primitive = tokens.color.semantic[theme][token] as PrimitiveColor;
  const value = tokens.color.primitive[primitive];
  if (!value)
    throw new Error(
      `Unknown primitive color: ${theme}.${token} → ${primitive}`,
    );
  return value;
}

export const component = tokens.component;
export const focus = tokens.focus;
export const opacity = tokens.opacity;
export const space = tokens.space;
export const radius = tokens.radius;
export const font = tokens.font;
export const motion = tokens.motion;
export const elevation = tokens.elevation;
export const zIndex = tokens.zIndex;
export const breakpoint = tokens.breakpoint;
