import {
  CalculationRequestEnvelopeSchema,
  CalculationResponseSchema,
  ErrorSchema,
  FlightItemSchema,
  ItemResultSchema,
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
        CalculationRequest: input(CalculationRequestEnvelopeSchema),
        FlightItem: input(FlightItemSchema),
        ItemResult: output(ItemResultSchema),
        CalculationResponse: output(CalculationResponseSchema),
      },
    },
  };
}
