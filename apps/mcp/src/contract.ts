import {
  CalculationRequestEnvelopeSchema,
  type CalculationRequestEnvelope,
  type CalculationResponse,
  type MethodologySummary,
} from '@travel-emissions/contracts';
import { z } from 'zod';

// MCP tool contract. Both tools are thin: the request/response shapes are the REST contract
// (@travel-emissions/contracts), so MCP cannot diverge from REST or reinterpret an emission.
export const TOOL_NAMES = {
  calculate: 'calculate_emissions',
  methodologies: 'list_methodologies',
} as const;

export const CALCULATE_DESCRIPTION =
  'Calculate emissions for travel items with an explicit, published methodology. ' +
  'Every item must name its methodology (discover them with list_methodologies). ' +
  'Unsupported or invalid items are returned per item with an error code and no number.';
export const METHODOLOGIES_DESCRIPTION =
  'List approved methodologies and their releases, inputs, boundaries and limitations.';

export const calculateInput = CalculationRequestEnvelopeSchema.shape;
export const methodologiesInput = {
  activity_type: z.string().optional(),
} as const;

// The calculation port is the application service REST also uses.
export interface CalculationPort {
  calculate(req: CalculationRequestEnvelope): Promise<CalculationResponse>;
}
export interface MethodologyPort {
  list(activityType?: string): { methodologies: MethodologySummary[] };
}
