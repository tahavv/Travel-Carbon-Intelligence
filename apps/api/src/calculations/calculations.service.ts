import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  CalculationOptionsSchema,
  type CalculationRequestEnvelope,
  type CalculationResponse,
} from '@travel-emissions/contracts';
import { DispatcherService } from '../methodologies/dispatcher.service.js';
import { aggregate } from './aggregation.js';
import { runItems } from './multi-item.js';

@Injectable()
export class CalculationsService {
  constructor(
    @Inject(DispatcherService) private readonly dispatcher: DispatcherService,
  ) {}

  async calculate(
    req: CalculationRequestEnvelope,
  ): Promise<CalculationResponse> {
    const opts = CalculationOptionsSchema.parse(req.options ?? {});
    const items = (
      await runItems(req.items, this.dispatcher, opts.carbon_unit)
    ).map(
      // include_audit only hides the trace; the numbers are computed identically.
      (i) => {
        if (opts.include_audit) return i;
        const { audit: _audit, ...rest } = i;
        return rest;
      },
    );
    const ok = items.filter((i) => i.status === 'success').length;
    return {
      calculation_id: randomUUID(),
      status: ok === items.length ? 'success' : ok === 0 ? 'failed' : 'partial',
      total: aggregate(items),
      items,
    };
  }
}
