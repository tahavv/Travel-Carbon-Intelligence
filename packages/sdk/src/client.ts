import type { z } from 'zod';
import type {
  ApiErrorBody,
  CalculationRequestEnvelopeSchema,
  CalculationResponse,
  MethodologySummary,
} from '@travel-emissions/contracts';
import { OPERATIONS } from './operations.generated.js';

export type CalculationRequest = z.input<
  typeof CalculationRequestEnvelopeSchema
>;

export class ApiClientError extends Error {
  constructor(
    readonly status: number,
    readonly error: ApiErrorBody,
  ) {
    super(`${error.code}: ${error.message}`);
  }
}

export interface ClientOptions {
  baseUrl: string;
  apiKey: string;
  fetch?: typeof fetch;
}

type OperationId = keyof typeof OPERATIONS;

export class EmissionsClient {
  constructor(private readonly o: ClientOptions) {}

  private async call<T>(
    op: OperationId,
    params: Record<string, string> = {},
    body?: unknown,
    query?: Record<string, string>,
  ): Promise<T> {
    const { method, path } = OPERATIONS[op];
    const url = new URL(
      path.replace(/\{(\w+)\}/g, (_, k: string) =>
        encodeURIComponent(params[k] ?? ''),
      ),
      this.o.baseUrl,
    );
    for (const [k, v] of Object.entries(query ?? {}))
      url.searchParams.set(k, v);
    const res = await (this.o.fetch ?? fetch)(url, {
      method,
      headers: {
        authorization: `Bearer ${this.o.apiKey}`,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = (await res.json()) as unknown;
    if (!res.ok) throw new ApiClientError(res.status, json as ApiErrorBody);
    return json as T;
  }

  createCalculation(req: CalculationRequest) {
    return this.call<CalculationResponse>('createCalculation', {}, req);
  }
  getCalculation(id: string, includeAudit = false) {
    return this.call<CalculationResponse>(
      'getCalculation',
      { calculationId: id },
      undefined,
      includeAudit ? { include_audit: 'true' } : undefined,
    );
  }
  listMethodologies() {
    return this.call<{ methodologies: MethodologySummary[] }>(
      'listMethodologies',
    );
  }
}
