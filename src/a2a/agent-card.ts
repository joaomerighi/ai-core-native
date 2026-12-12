import { z } from 'zod';

export const AGENT_SCOPES = [
  'course:read',
  'enrollment:read',
  'evidence:draft',
] as const;
export type AgentScope = (typeof AGENT_SCOPES)[number];

export const SCOPE_DESCRIPTIONS: Record<AgentScope, string> = {
  'course:read': 'Read published course content',
  'enrollment:read': "Read the user's own enrollment progress",
  'evidence:draft': 'Create an evidence draft',
};

/**
 * Internal capability registry: what we actually expose, with the metadata
 * needed to keep the public A2A card honest.
 */
export const AgentCapability = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9_]*$/),
    name: z.string().min(1),
    description: z.string().min(20),
    tags: z.array(z.string().min(1)).min(1),
    scope: z.enum(AGENT_SCOPES),
    sideEffect: z.enum(['none', 'draft']),
    mcpTool: z.string().min(1),
    restEndpoint: z
      .string()
      .regex(/^(GET|POST|PATCH|DELETE) \/\S+$/)
      .optional(),
  })
  .strict();

export const AGENT_CAPABILITIES = z.array(AgentCapability).parse([
  {
    id: 'read_progress',
    name: 'Read enrollment progress',
    description:
      'Returns the derived progress of an enrollment the caller can see.',
    tags: ['progress', 'enrollment'],
    scope: 'enrollment:read',
    sideEffect: 'none',
    mcpTool: 'get_enrollment_progress',
    restEndpoint: 'GET /v1/enrollments/{enrollmentId}/progress',
  },
  {
    id: 'search_content',
    name: 'Search course content',
    description:
      'Searches the published content of a course version and returns cited snippets.',
    tags: ['search', 'content'],
    scope: 'course:read',
    sideEffect: 'none',
    mcpTool: 'search_course_content',
  },
  {
    id: 'draft_evidence',
    name: 'Draft evidence',
    description:
      'Creates an evidence draft for a mission. It never submits or approves a gate.',
    tags: ['evidence', 'draft'],
    scope: 'evidence:draft',
    sideEffect: 'draft',
    mcpTool: 'draft_evidence',
  },
]);

/** A2A v1.0 skill shape (standard fields only). */
export const SecurityRequirement = z
  .object({
    schemes: z.record(
      z.string(),
      z.object({ list: z.array(z.string()).min(1) }).strict(),
    ),
  })
  .strict();

export const A2aSkill = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    description: z.string().min(1),
    tags: z.array(z.string().min(1)).min(1),
    examples: z.array(z.string()).optional(),
    inputModes: z.array(z.string()).optional(),
    outputModes: z.array(z.string()).optional(),
    securityRequirements: z.array(SecurityRequirement).optional(),
  })
  .strict();

/** A2A v1.0 card profile: supportedInterfaces, standard skills, OAuth security. */
export const A2aAgentCard = z
  .object({
    name: z.string().min(1),
    description: z.string().min(20),
    version: z.string().regex(/^\d+\.\d+\.\d+$/),
    supportedInterfaces: z
      .array(
        z
          .object({
            url: z.string().url(),
            protocolBinding: z.string().min(1),
            protocolVersion: z.string().min(1),
          })
          .strict(),
      )
      .min(1),
    capabilities: z
      .object({ streaming: z.boolean(), pushNotifications: z.boolean() })
      .strict(),
    defaultInputModes: z.array(z.string()).min(1),
    defaultOutputModes: z.array(z.string()).min(1),
    skills: z.array(A2aSkill).min(1),
    // A2A v1.0 SecurityScheme is a oneof keyed by the scheme arm.
    securitySchemes: z.record(
      z.string(),
      z
        .object({
          oauth2SecurityScheme: z
            .object({
              flows: z
                .object({
                  authorizationCode: z
                    .object({
                      authorizationUrl: z.string().url(),
                      tokenUrl: z.string().url(),
                      scopes: z.record(z.string(), z.string()),
                    })
                    .strict(),
                })
                .strict(),
            })
            .strict(),
        })
        .strict(),
    ),
    securityRequirements: z.array(SecurityRequirement).min(1),
  })
  .strict();

export type A2aAgentCard = z.infer<typeof A2aAgentCard>;

/** The public card is generated from the internal registry. */
export function buildAgentCard(): A2aAgentCard {
  return A2aAgentCard.parse({
    name: 'Core AI-Native',
    description:
      'A free-to-learn AI-native engineering course with evidence-gated missions and an advisory AI mentor.',
    version: '0.1.0',
    supportedInterfaces: [
      {
        url: 'https://core-ai-native.example/a2a',
        protocolBinding: 'HTTP+JSON',
        protocolVersion: '1.0',
      },
    ],
    capabilities: { streaming: false, pushNotifications: false },
    defaultInputModes: ['text/plain'],
    defaultOutputModes: ['application/json'],
    skills: AGENT_CAPABILITIES.map((capability) => ({
      id: capability.id,
      name: capability.name,
      description: capability.description,
      tags: capability.tags,
      securityRequirements: [
        { schemes: { oauth2: { list: [capability.scope] } } },
      ],
    })),
    securitySchemes: {
      oauth2: {
        oauth2SecurityScheme: {
          flows: {
            authorizationCode: {
              authorizationUrl: 'https://auth.example/authorize',
              tokenUrl: 'https://auth.example/token',
              scopes: SCOPE_DESCRIPTIONS,
            },
          },
        },
      },
    },
    // Any one of the registered scopes can satisfy a call.
    securityRequirements: AGENT_SCOPES.map((scope) => ({
      schemes: { oauth2: { list: [scope] } },
    })),
  });
}

export const AGENT_CARD = buildAgentCard();
