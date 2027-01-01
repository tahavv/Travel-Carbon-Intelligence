import {
  AirportSchema,
  CalculationRequestEnvelopeSchema,
  CalculationResponseSchema,
  ErrorSchema,
  FlightItemSchema,
  ItemResultSchema,
  MethodologySummarySchema,
  ReleaseSummarySchema,
} from '@travel-emissions/contracts';
import { z } from 'zod';

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const json = (name: string) => ({
  content: { 'application/json': { schema: ref(name) } },
});

// Generated from the Zod contracts so docs cannot drift from validation. Only implemented
// endpoints are listed; the full target API is designed in specs/001-travel-emissions-mvp/contracts.
const idParam = {
  name: 'id',
  in: 'path',
  required: true,
  schema: { type: 'string' },
};
const internalOp = (
  operationId: string,
  summary: string,
  extra: Record<string, unknown> = {},
) => ({
  operationId,
  summary,
  security: [{ internalToken: [] }],
  responses: {
    '200': { description: 'OK' },
    '401': { description: 'Internal credential required', ...json('Error') },
  },
  ...extra,
});
const freeBody = {
  requestBody: {
    content: { 'application/json': { schema: { type: 'object' } } },
  },
};
// Loosely documented on purpose: the controllers validate; the reference only needs to reach them.
const internalPaths = {
  '/internal/sources': {
    post: internalOp('registerSource', 'Register a source document', freeBody),
  },
  '/internal/extractions': {
    post: internalOp('createExtraction', 'Start an extraction run', freeBody),
  },
  '/internal/extractions/{id}': {
    get: internalOp('getExtraction', 'Get an extraction run', {
      parameters: [idParam],
    }),
  },
  '/internal/releases/{id}/submit-review': {
    post: internalOp('submitReview', 'Submit a release for review', {
      parameters: [idParam],
    }),
  },
  '/internal/releases/{id}/decisions': {
    post: internalOp('recordDecision', 'Record a review decision', {
      parameters: [idParam],
      ...freeBody,
    }),
  },
  '/internal/releases/{id}/publish': {
    post: internalOp('publishRelease', 'Publish an approved release', {
      parameters: [idParam],
    }),
  },
  '/internal/metrics': {
    get: internalOp('metrics', 'Operational metrics'),
  },
  '/internal/providers/health': {
    get: internalOp('providerHealth', 'External provider health'),
  },
};

// `internal: true` (development only) also lists the /internal/* endpoints; the served production
// document never does (specs/002-api-sandbox-auth).
export function buildOpenApi(opts: { internal?: boolean } = {}) {
  const input = (s: z.ZodType) => z.toJSONSchema(s, { io: 'input' });
  const output = (s: z.ZodType) => z.toJSONSchema(s, { io: 'output' });
  return {
    openapi: '3.1.0',
    info: { title: 'Travel Emissions Intelligence API', version: '0.1.0' },
    servers: [{ url: '/' }],
    security: [{ apiKey: [] }],
    paths: {
      '/health': {
        get: {
          operationId: 'health',
          security: [],
          responses: { '200': { description: 'Alive' } },
        },
      },
      '/ready': {
        get: {
          operationId: 'ready',
          security: [],
          responses: {
            '200': { description: 'Required dependencies available' },
            '503': { description: 'Not ready', ...json('Error') },
          },
        },
      },
      '/v1/methodologies': {
        get: {
          operationId: 'listMethodologies',
          parameters: [
            { name: 'activity_type', in: 'query', schema: { type: 'string' } },
          ],
          responses: {
            '200': { description: 'Methodologies with an approved release' },
          },
        },
      },
      '/v1/methodologies/{id}': {
        get: {
          operationId: 'getMethodology',
          parameters: [
            {
              name: 'id',
              in: 'path',
              required: true,
              schema: { type: 'string' },
            },
          ],
          responses: {
            '200': {
              description: 'Methodology',
              ...json('MethodologySummary'),
            },
            '404': { description: 'Not found', ...json('Error') },
          },
        },
      },
      '/v1/methodologies/{id}/releases': {
        get: {
          operationId: 'listMethodologyReleases',
          parameters: [
            {
              name: 'id',
              in: 'path',
              required: true,
              schema: { type: 'string' },
            },
          ],
          responses: {
            '200': {
              description: 'Releases (approved, deprecated, withdrawn)',
            },
            '404': { description: 'Not found', ...json('Error') },
          },
        },
      },
      '/v1/methodologies/{id}/releases/{version}': {
        get: {
          operationId: 'getMethodologyRelease',
          parameters: [
            {
              name: 'id',
              in: 'path',
              required: true,
              schema: { type: 'string' },
            },
            {
              name: 'version',
              in: 'path',
              required: true,
              schema: { type: 'string' },
            },
          ],
          responses: {
            '200': { description: 'Release', ...json('ReleaseSummary') },
            '404': { description: 'Not found', ...json('Error') },
          },
        },
      },
      '/v1/airports/search': {
        get: {
          operationId: 'searchAirports',
          parameters: [
            {
              name: 'q',
              in: 'query',
              required: true,
              schema: { type: 'string', minLength: 2 },
            },
            {
              name: 'limit',
              in: 'query',
              schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 },
            },
          ],
          responses: {
            '200': { description: 'Matches and the reference release used' },
            '400': { description: 'Invalid query', ...json('Error') },
          },
        },
      },
      '/v1/calculations': {
        post: {
          operationId: 'createCalculation',
          requestBody: { required: true, ...json('CalculationRequest') },
          responses: {
            '200': {
              description:
                'Per-item results; failed or unsupported items stay visible in the body',
              ...json('CalculationResponse'),
            },
            '400': {
              description: 'Malformed request envelope',
              ...json('Error'),
            },
          },
        },
      },
      ...(opts.internal ? internalPaths : {}),
      '/v1/calculations/{calculationId}': {
        get: {
          operationId: 'getCalculation',
          parameters: [
            {
              name: 'calculationId',
              in: 'path',
              required: true,
              schema: { type: 'string', format: 'uuid' },
            },
            {
              name: 'include_audit',
              in: 'query',
              required: false,
              schema: { type: 'boolean' },
            },
          ],
          responses: {
            '200': {
              description: 'The stored result, exactly as recorded',
              ...json('CalculationResponse'),
            },
            '404': { description: 'Unknown id', ...json('Error') },
          },
        },
      },
    },
    components: {
      securitySchemes: {
        apiKey: {
          type: 'http',
          scheme: 'bearer',
          description: 'Customer API key',
        },
        ...(opts.internal
          ? {
              internalToken: {
                type: 'apiKey',
                in: 'header',
                name: 'x-internal-token',
                description: 'Internal token (INTERNAL_API_TOKEN)',
              },
            }
          : {}),
      },
      schemas: {
        Error: output(ErrorSchema),
        Airport: output(AirportSchema),
        CalculationRequest: input(CalculationRequestEnvelopeSchema),
        FlightItem: input(FlightItemSchema),
        ItemResult: output(ItemResultSchema),
        CalculationResponse: output(CalculationResponseSchema),
        MethodologySummary: output(MethodologySummarySchema),
        ReleaseSummary: output(ReleaseSummarySchema),
      },
    },
  };
}
