import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  CalculationRequestEnvelopeSchema,
  describeFlightInputs,
  type CalculationRequestEnvelope,
  type CalculationResponse,
  type InputField,
  type MethodologySummary,
} from '@travel-emissions/contracts';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/validation.js';
import { InternalAccessGuard } from '../review/internal-access.guard.js';
import {
  MethodologiesController,
  REGISTRY,
} from '../methodologies/methodologies.controller.js';
import type { Registry } from '../methodologies/registry-loader.js';
import {
  PROVIDERS,
  type ProviderAdapter,
} from '../providers/provider-adapter.js';
import { AIRPORTS } from '../reference-data/airports.controller.js';
import type { AirportResolver } from '../reference-data/airport-resolver.js';
import { CalculationsService } from './calculations.service.js';

const SearchQuery = z.object({
  q: z.string().min(2),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

export const CONSOLE_CLIENT_ID = 'admin-console';

export type ConsoleMethodology = Omit<MethodologySummary, 'kind'> & {
  kind: MethodologySummary['kind'];
  // Providers have no registry releases: their inputs sit here.
  input_fields?: InputField[];
};

// Admin-console facade over the public endpoints (spec 004). It adds no logic: it calls the same
// MethodologiesController, airport resolver and CalculationsService as /v1, under the admin
// session (or internal token) instead of an API key.
@Controller('internal/console')
@UseGuards(InternalAccessGuard)
export class ConsoleController {
  constructor(
    @Inject(REGISTRY) private readonly registry: Registry,
    @Inject(PROVIDERS) private readonly providers: ProviderAdapter[],
    @Inject(AIRPORTS) private readonly airports: AirportResolver,
    @Inject(CalculationsService) private readonly service: CalculationsService,
  ) {}

  @Get('methodologies')
  methodologies(): { methodologies: ConsoleMethodology[] } {
    const registered = new MethodologiesController(this.registry).list();
    const providers: ConsoleMethodology[] = this.providers.map((p) => ({
      id: p.methodologyId,
      name: p.name,
      activity_type: 'flight',
      kind: 'external_provider',
      publisher: p.publisher,
      releases: [],
      input_fields: describeFlightInputs(
        p.inputs,
        p.inputOptions &&
          Object.fromEntries(
            Object.entries(p.inputOptions).map(([k, v]) => [k, [...v]]),
          ),
      ),
    }));
    return { methodologies: [...registered.methodologies, ...providers] };
  }

  @Get('airports/search')
  search(
    @Query(new ZodValidationPipe(SearchQuery)) q: z.infer<typeof SearchQuery>,
  ) {
    return {
      reference_release: this.airports.release?.release ?? 'none',
      airports: this.airports.search(q.q, q.limit),
    };
  }

  @Post('calculations')
  @HttpCode(200)
  calculate(
    @Body(new ZodValidationPipe(CalculationRequestEnvelopeSchema))
    body: CalculationRequestEnvelope,
  ): Promise<CalculationResponse> {
    return this.service.calculate(body, CONSOLE_CLIENT_ID);
  }
}
