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
  Req,
} from '@nestjs/common';
import {
  CalculationRequestEnvelopeSchema,
  type CalculationRequestEnvelope,
  type CalculationResponse,
} from '@travel-emissions/contracts';
import type { AuthedRequest } from '../common/auth/api-key.guard.js';
import type { Response } from 'express';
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
    @Req() req: AuthedRequest,
  ): Promise<CalculationResponse> {
    const res = await this.service.calculate(body, req.clientId);
    (req.res as Response).locals.calculationId = res.calculation_id;
    return res;
  }

  // Stored result, exactly as recorded. Not public until API-key auth exists (T124).
  @Get(':id')
  async get(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: AuthedRequest,
    @Query('include_audit') audit?: string,
  ): Promise<CalculationResponse> {
    const items = (await this.replays.records(id, req.clientId)).map((r) => {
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
  replay(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: AuthedRequest,
  ) {
    return this.replays.replay(id, req.clientId);
  }
}
