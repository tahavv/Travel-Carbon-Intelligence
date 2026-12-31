import { Body, Controller, Post } from '@nestjs/common';
import {
  CalculationRequestEnvelopeSchema,
  type CalculationRequestEnvelope,
} from '@travel-emissions/contracts';
import { ApiError } from '../common/errors.js';
import { ZodValidationPipe } from '../common/validation.js';

@Controller('v1/calculations')
export class CalculationsController {
  // Validates the envelope only. No calculation service exists until T060; never fake a result.
  @Post()
  create(
    @Body(new ZodValidationPipe(CalculationRequestEnvelopeSchema))
    _body: CalculationRequestEnvelope,
  ): never {
    throw new ApiError(
      501,
      'NOT_IMPLEMENTED',
      'Calculation service is not implemented yet',
    );
  }
}
