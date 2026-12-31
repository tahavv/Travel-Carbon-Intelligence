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
export function buildOpenApi() {
  const input = (s: z.ZodType) => z.toJSONSchema(s, { io: 'input' });
  const output = (s: z.ZodType) => z.toJSONSchema(s, { io: 'output' });
  return {
    openapi: '3.1.0',
    info: { title: 'Travel Emissions Intelligence API', version: '0.1.0' },
    paths: {
      '/health': {
        get: {
          operationId: 'health',
          responses: { '200': { description: 'Alive' } },
        },
      },
      '/ready': {
        get: {
          operationId: 'ready',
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
              description: 'Not available yet (T060)',
              ...json('CalculationResponse'),
            },
            '400': {
              description: 'Malformed request envelope',
              ...json('Error'),
            },
            '501': {
              description: 'Calculation service not implemented yet',
              ...json('Error'),
            },
          },
        },
      },
    },
    components: {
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
