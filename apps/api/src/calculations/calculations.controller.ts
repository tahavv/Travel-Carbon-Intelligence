import { Body, Controller, HttpCode, Inject, Post } from '@nestjs/common';
import {
  CalculationRequestEnvelopeSchema,
  type CalculationRequestEnvelope,
  type CalculationResponse,
} from '@travel-emissions/contracts';
import { ZodValidationPipe } from '../common/validation.js';
import { CalculationsService } from './calculations.service.js';

@Controller('v1/calculations')
export class CalculationsController {
  constructor(
    @Inject(CalculationsService) private readonly service: CalculationsService,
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
}
