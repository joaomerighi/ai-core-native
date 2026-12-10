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
});
