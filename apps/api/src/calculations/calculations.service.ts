import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  CalculationOptionsSchema,
  type CalculationRequestEnvelope,
  type CalculationResponse,
} from '@travel-emissions/contracts';
import {
  CALCULATION_RECORDS,
  type RecordStore,
} from './calculation-record.repository.js';
import { DispatcherService } from '../methodologies/dispatcher.service.js';
import { metrics } from '../common/metrics.js';
import { aggregate } from './aggregation.js';
import { runItems } from './multi-item.js';

@Injectable()
export class CalculationsService {
  constructor(
    @Inject(DispatcherService) private readonly dispatcher: DispatcherService,
    @Inject(CALCULATION_RECORDS) private readonly store: RecordStore,
  ) {}

  async calculate(
    req: CalculationRequestEnvelope,
    clientId?: string,
  ): Promise<CalculationResponse> {
    const opts = CalculationOptionsSchema.parse(req.options ?? {});
    const full = await runItems(req.items, this.dispatcher, opts.carbon_unit);
    const calculationId = randomUUID();
    // The full trace is always stored; include_audit only hides it in the response.
    await this.store.save(calculationId, req.items, full, clientId);
    for (const i of full)
      metrics.inc('calculation_items_total', {
        activity: i.type,
        methodology: i.methodology?.id ?? 'none',
        status: i.status,
        ...(i.error ? { error: i.error.code } : {}),
      });
    const items = full.map((i) => {
      if (opts.include_audit) return i;
      const { audit: _audit, ...rest } = i;
      return rest;
    });
    const ok = items.filter((i) => i.status === 'success').length;
    return {
      calculation_id: calculationId,
      status: ok === items.length ? 'success' : ok === 0 ? 'failed' : 'partial',
      total: aggregate(items),
      items,
    };
  }
}
