import { z } from 'zod';
import {
  ContentVersionId,
  EnrollmentId,
  ProgressResponse,
} from '../contracts/enrollment';

/**
 * MCP tool catalog.
 *
 * AI tools are read-only or draft-only (AI-6). There is no "mutate" capability:
 * state changes go through deterministic services, never through a tool call.
 */
export const TOOL_CAPABILITIES = ['read', 'draft'] as const;

export interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  capability: (typeof TOOL_CAPABILITIES)[number];
  scopes: readonly string[];
  input: z.ZodType;
  output: z.ZodType;
  examples: ReadonlyArray<{ input: unknown; output: unknown }>;
}

export const TOOLS: readonly ToolDefinition[] = [
  {
    name: 'get_enrollment_progress',
    title: 'Get enrollment progress',
    description:
      'Returns the derived progress of an enrollment the caller is allowed to see.',
    capability: 'read',
    scopes: ['enrollment:read'],
    input: z.object({ enrollmentId: EnrollmentId }).strict(),
    output: ProgressResponse,
    examples: [
      {
        input: { enrollmentId: 'enr_01JABCDEFGHJKMNPQRSTVWXYZ1' },
        output: {
          enrollmentId: 'enr_01JABCDEFGHJKMNPQRSTVWXYZ1',
          state: 'Active',
          contentVersionId: 'cv_01JABCDEFGHJKMNPQRSTVWXYZ3',
          progress: {
            mandatoryGates: 45,
            approvedGates: 12,
            percent: 26,
            byTier: [
              { tier: 1, approved: 8, total: 15 },
              { tier: 2, approved: 4, total: 16 },
              { tier: 3, approved: 0, total: 14 },
            ],
            missions: [
              {
                missionId: 'p01_1',
                code: '01.1',
                title: 'Problem, Pain & JTBD',
                tier: 1,
                gateState: 'Approved',
              },
            ],
          },
          updatedAt: '2026-12-10T17:35:00Z',
        },
      },
    ],
  },
  {
    name: 'search_course_content',
    title: 'Search course content',
    description:
      'Searches the published content of a course version and returns cited snippets.',
    capability: 'read',
    scopes: ['course:read'],
    input: z
      .object({
        contentVersionId: ContentVersionId,
        query: z.string().min(2).max(200),
        limit: z.number().int().min(1).max(20).default(5),
      })
      .strict(),
    output: z.array(
      z
        .object({
          missionId: z.string(),
          code: z.string(),
          snippet: z.string(),
          score: z.number().min(0).max(1),
        })
        .strict(),
    ),
    examples: [
      {
        input: {
          contentVersionId: 'cv_01JABCDEFGHJKMNPQRSTVWXYZ3',
          query: 'idempotency',
          limit: 3,
        },
        output: [
          {
            missionId: 'p03_4',
            code: '03.4',
            snippet:
              'Every unsafe mutation is idempotent or documented as unsafe to retry.',
            score: 0.82,
          },
        ],
      },
    ],
  },
  {
    name: 'draft_evidence',
    title: 'Draft evidence',
    description:
      'Creates a draft of evidence for a mission. It never submits or approves a gate.',
    capability: 'draft',
    scopes: ['evidence:draft'],
    input: z
      .object({
        enrollmentId: EnrollmentId,
        missionId: z.string().min(1).max(100),
        commitRef: z.string().min(4).max(100),
        summary: z.string().min(25).max(2000),
      })
      .strict(),
    output: z
      .object({
        draftId: z.string(),
        accepted: z.boolean(),
        notes: z.string().optional(),
      })
      .strict(),
    examples: [
      {
        input: {
          enrollmentId: 'enr_01JABCDEFGHJKMNPQRSTVWXYZ1',
          missionId: 'p03_4',
          commitRef: 'a1b2c3d',
          summary:
            'The API validates idempotency keys with a unique constraint.',
        },
        output: {
          draftId: 'drf_01JABCDEFGHJKMNPQRSTVWXYZ6',
          accepted: true,
          notes:
            'Draft only. Submit it through the deterministic evidence service.',
        },
      },
    ],
  },
];

/** Serializable manifest compatible with MCP tool discovery. */
export function buildMcpManifest() {
  return TOOLS.map((tool) => ({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    capability: tool.capability,
    scopes: [...tool.scopes],
    inputSchema: z.toJSONSchema(tool.input, { io: 'input' }),
    outputSchema: z.toJSONSchema(tool.output),
  }));
}
