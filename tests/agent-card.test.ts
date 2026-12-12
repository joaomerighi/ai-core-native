import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import YAML from 'yaml';
import {
  A2aAgentCard,
  A2aSkill,
  AGENT_CAPABILITIES,
  AGENT_CARD,
  AGENT_SCOPES,
  AgentCapability,
} from '../src/a2a/agent-card';
import { TOOLS } from '../src/mcp/tools';

const openapi = YAML.parse(
  readFileSync(
    fileURLToPath(new URL('../docs/specs/openapi.yaml', import.meta.url)),
    'utf8',
  ),
);

const manifest = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../docs/a2a/agent-card.json', import.meta.url)),
    'utf8',
  ),
);

describe('agent card', () => {
  it('validates the generated card against the A2A profile schema', () => {
    expect(A2aAgentCard.safeParse(AGENT_CARD).success).toBe(true);
  });

  it('matches the published JSON manifest', () => {
    expect(manifest).toEqual(AGENT_CARD);
  });

  it('exposes standard skills only', () => {
    for (const skill of AGENT_CARD.skills) {
      expect(A2aSkill.safeParse(skill).success, skill.id).toBe(true);
    }
  });

  it('declares no capability with a committed side effect', () => {
    for (const capability of AGENT_CAPABILITIES) {
      expect(['none', 'draft']).toContain(capability.sideEffect);
    }
  });

  it('maps every capability to a real MCP tool with a compatible scope', () => {
    for (const capability of AGENT_CAPABILITIES) {
      const tool = TOOLS.find(
        (candidate) => candidate.name === capability.mcpTool,
      );
      expect(tool, capability.mcpTool).toBeTruthy();
      expect(tool?.scopes as readonly string[]).toContain(capability.scope);
    }
  });

  it('maps every REST endpoint to a real method and path', () => {
    for (const capability of AGENT_CAPABILITIES) {
      if (!capability.restEndpoint) continue;
      const [method, path] = capability.restEndpoint.split(' ') as [
        string,
        string,
      ];
      expect(openapi.paths[path], capability.restEndpoint).toBeTruthy();
      expect(
        openapi.paths[path][method.toLowerCase()],
        capability.restEndpoint,
      ).toBeTruthy();
    }
  });

  it('advertises exactly the registered scopes', () => {
    const advertised = new Set(
      AGENT_CARD.securityRequirements.flatMap((requirement) =>
        Object.values(requirement.schemes).flatMap((scheme) => scheme.list),
      ),
    );
    expect([...advertised].sort()).toEqual([...AGENT_SCOPES].sort());

    const flowScopes = Object.keys(
      AGENT_CARD.securitySchemes['oauth2']?.oauth2SecurityScheme.flows
        .authorizationCode.scopes ?? {},
    );
    expect(flowScopes.sort()).toEqual([...AGENT_SCOPES].sort());
  });

  it('keeps the agent scopes inside OpenAPI and never advertises first-party scopes', () => {
    const oauthScopes = Object.keys(
      openapi.components.securitySchemes.oauth2.flows.authorizationCode
        .scopes ?? {},
    );
    for (const scope of AGENT_SCOPES) {
      expect(oauthScopes, scope).toContain(scope);
    }
    for (const firstParty of ['enrollment:write', 'assessment:write']) {
      expect(oauthScopes, firstParty).toContain(firstParty);
      expect(AGENT_SCOPES as readonly string[]).not.toContain(firstParty);
    }
  });

  it('has unique capability and skill ids in the same order', () => {
    const capabilityIds = AGENT_CAPABILITIES.map((capability) => capability.id);
    expect(new Set(capabilityIds).size).toBe(capabilityIds.length);
    expect(AGENT_CARD.skills.map((skill) => skill.id)).toEqual(capabilityIds);
  });

  it('requires an MCP tool and a well-formed endpoint in the registry', () => {
    const [first] = AGENT_CAPABILITIES;
    expect(first).toBeTruthy();
    if (!first) return;
    const { mcpTool: _mcpTool, ...withoutTool } = first;
    expect(AgentCapability.safeParse(withoutTool).success).toBe(false);

    const badEndpoint = {
      ...AGENT_CAPABILITIES[0],
      restEndpoint: '/v1/enrollments',
    };
    expect(AgentCapability.safeParse(badEndpoint).success).toBe(false);
  });

  it('binds each skill to its capability scope', () => {
    for (const capability of AGENT_CAPABILITIES) {
      const skill = AGENT_CARD.skills.find(
        (candidate) => candidate.id === capability.id,
      );
      const scopes =
        skill?.securityRequirements?.flatMap((requirement) =>
          Object.values(requirement.schemes).flatMap((scheme) => scheme.list),
        ) ?? [];
      expect(scopes).toEqual([capability.scope]);
    }
  });
});
