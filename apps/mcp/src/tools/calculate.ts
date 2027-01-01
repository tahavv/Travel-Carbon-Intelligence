import {
  CalculationRequestEnvelopeSchema,
  type CalculationResponse,
} from '@travel-emissions/contracts';
import type { CalculationPort } from '../contract.js';

export type ToolResult = {
  content: { type: 'text'; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

export const ok = (body: object): ToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(body) }],
  structuredContent: body as Record<string, unknown>,
});
export const rejected = (code: string, message: string): ToolResult => ({
  isError: true,
  content: [
    { type: 'text', text: JSON.stringify({ error: { code, message } }) },
  ],
  structuredContent: { error: { code, message } },
});

// Same validation and same service as POST /v1/calculations. An invalid envelope is rejected
// (as REST answers 400 INVALID_INPUT); an invalid item is a per-item failure inside the result.
export async function calculateTool(
  port: CalculationPort,
  args: unknown,
): Promise<ToolResult> {
  const parsed = CalculationRequestEnvelopeSchema.safeParse(args);
  if (!parsed.success)
    return rejected(
      'INVALID_INPUT',
      parsed.error.issues[0]?.message ?? 'Invalid request',
    );
  const res: CalculationResponse = await port.calculate(parsed.data);
  return ok(res);
}
