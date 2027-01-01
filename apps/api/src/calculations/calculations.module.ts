import { Inject, Module, type OnModuleDestroy } from '@nestjs/common';
import pg from 'pg';
import { DispatcherService } from '../methodologies/dispatcher.service.js';
import { MethodologiesModule } from '../methodologies/methodologies.module.js';
import { AirportsModule } from '../reference-data/airports.module.js';
import { PROVIDERS } from '../providers/provider-adapter.js';
import { ConsoleController } from './console.controller.js';
import { ProviderHealthController } from '../providers/health.js';
import { TimAdapter } from '../providers/tim/tim.adapter.js';
import { PG_POOL } from '../review/review.tokens.js';
import {
  CALCULATION_RECORDS,
  CalculationRecordRepository,
  type RecordStore,
} from './calculation-record.repository.js';
import { CalculationsController } from './calculations.controller.js';
import { CalculationsService } from './calculations.service.js';
import { ReplayService } from './replay.service.js';

// CALCULATION_RECORDS=off disables persistence (tests, DB-less runs). Default is on (ADR 0005).
const noStore: RecordStore = { save: async () => {}, load: async () => [] };

@Module({
  imports: [MethodologiesModule, AirportsModule],
  controllers: [
    CalculationsController,
    ProviderHealthController,
    ConsoleController,
  ],
  providers: [
    CalculationsService,
    ReplayService,
    DispatcherService,
    { provide: PROVIDERS, useFactory: () => [new TimAdapter()] },
    {
      provide: PG_POOL, // lazy connect: no database needed until the first query
      useFactory: () =>
        new pg.Pool({ connectionString: process.env.DATABASE_URL }),
    },
    {
      provide: CALCULATION_RECORDS,
      inject: [PG_POOL],
      useFactory: (pool: pg.Pool) =>
        process.env.CALCULATION_RECORDS === 'off'
          ? noStore
          : new CalculationRecordRepository(pool),
    },
  ],
})
export class CalculationsModule implements OnModuleDestroy {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}
  async onModuleDestroy() {
    await this.pool.end();
  }
}
