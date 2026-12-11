import { describe, expect, it } from 'vitest';
import { buildMcpManifest, TOOL_CAPABILITIES, TOOLS } from '../src/mcp/tools';

describe('MCP tool catalog', () => {
  it('uses unique snake_case names', () => {
    const names = TOOLS.map((tool) => tool.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) {
      expect(name).toMatch(/^[a-z][a-z0-9_]*$/);
    }
  });

  it('never exposes a mutating capability (AI-6)', () => {
    expect(TOOL_CAPABILITIES as readonly string[]).not.toContain('mutate');
    for (const tool of TOOLS) {
      expect(TOOL_CAPABILITIES as readonly string[]).toContain(tool.capability);
    }
  });

  it('requires at least one auth scope per tool', () => {
    for (const tool of TOOLS) {
      expect(tool.scopes.length).toBeGreaterThan(0);
    }
  });

  it('validates every example against its own schemas', () => {
    for (const tool of TOOLS) {
      expect(tool.examples.length).toBeGreaterThan(0);
      for (const example of tool.examples) {
        expect(
          tool.input.safeParse(example.input).success,
          `${tool.name} input`,
        ).toBe(true);
        expect(
          tool.output.safeParse(example.output).success,
          `${tool.name} output`,
        ).toBe(true);
      }
    }
  });

  it('generates a serializable manifest with JSON Schemas', () => {
    const manifest = buildMcpManifest();
    expect(manifest).toHaveLength(TOOLS.length);
    for (const tool of manifest) {
      expect(tool.inputSchema).toHaveProperty('type');
      expect(tool.outputSchema).toHaveProperty('type');
      expect(tool.scopes.length).toBeGreaterThan(0);
      expect(JSON.parse(JSON.stringify(tool))).toEqual(tool);
    }
  });

  it('bounds agent-provided evidence input', () => {
    const draft = TOOLS.find((tool) => tool.name === 'draft_evidence');
    expect(draft).toBeTruthy();
    const base = {
      enrollmentId: 'enr_01JABCDEFGHJKMNPQRSTVWXYZ1',
      missionId: 'p01_1',
      commitRef: 'a1b2c3d',
      summary: 'A summary that is long enough to pass the minimum length.',
    };
    expect(draft?.input.safeParse(base).success).toBe(true);
    expect(
      draft?.input.safeParse({ ...base, summary: 'x'.repeat(2001) }).success,
    ).toBe(false);
    expect(
      draft?.input.safeParse({ ...base, commitRef: 'x'.repeat(101) }).success,
    ).toBe(false);
  });

  it('preserves Zod constraints in the generated JSON Schema', () => {
    const manifest = buildMcpManifest();
    const draft = manifest.find((tool) => tool.name === 'draft_evidence');
    expect(draft).toBeTruthy();
    const schema = draft?.inputSchema as {
      required?: string[];
      properties?: Record<string, { maxLength?: number }>;
    };
    expect(schema.required).toContain('enrollmentId');
    expect(schema.properties?.['summary']?.maxLength).toBe(2000);
    expect(schema.properties?.['commitRef']?.maxLength).toBe(100);
  });
});
