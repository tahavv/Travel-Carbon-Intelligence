import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  CalculationRequestEnvelopeSchema,
  type CalculationRequestEnvelope,
  type CalculationResponse,
} from '@travel-emissions/contracts';
import { aggregate } from './aggregation.js';
import { ZodValidationPipe } from '../common/validation.js';
import { CalculationsService } from './calculations.service.js';
import { ReplayService } from './replay.service.js';

@Controller('v1/calculations')
export class CalculationsController {
  constructor(
    @Inject(CalculationsService) private readonly service: CalculationsService,
    @Inject(ReplayService) private readonly replays: ReplayService,
  ) {}

  // Always 200 for a valid envelope: per-item outcomes (including failures) are in the body.
  @Post()
  @HttpCode(200)
  async create(
    @Body(new ZodValidationPipe(CalculationRequestEnvelopeSchema))
    body: CalculationRequestEnvelope,
  ): Promise<CalculationResponse> {
    return this.service.calculate(body);
  }

  // Stored result, exactly as recorded. Not public until API-key auth exists (T124).
  @Get(':id')
  async get(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('include_audit') audit?: string,
  ): Promise<CalculationResponse> {
    const items = (await this.replays.records(id)).map((r) => {
      if (audit === 'true') return r.result_snapshot;
      const { audit: _a, ...rest } = r.result_snapshot;
      return rest;
    });
    const ok = items.filter((i) => i.status === 'success').length;
    return {
      calculation_id: id,
      status: ok === items.length ? 'success' : ok === 0 ? 'failed' : 'partial',
      total: aggregate(items),
      items,
    };
  }

  @Get(':id/replay')
  replay(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.replays.replay(id);
  }
}
