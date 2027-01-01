import { Inject, Module, type OnModuleDestroy } from '@nestjs/common';
import pg from 'pg';
import { ApprovalService } from './approval.service.js';
import { ExtractionsController } from './extractions.controller.js';
import { HttpObjectStorage, OBJECT_STORAGE } from './object-storage.js';
import { MetricsController } from './metrics.controller.js';
import { ReleasesController } from './releases.controller.js';
import { AuditController } from './audit.controller.js';
import { RunsController } from './runs.controller.js';
import { SettingsController } from './settings.controller.js';
import { ValuesController } from './values.controller.js';
import { PG_POOL } from './review.tokens.js';
import { SourcesController } from './sources.controller.js';

@Module({
  controllers: [
    SourcesController,
    ExtractionsController,
    ReleasesController,
    MetricsController,
    RunsController,
    ValuesController,
    SettingsController,
    AuditController,
  ],
  providers: [
    {
      provide: PG_POOL, // pg.Pool connects lazily, so the app starts (and non-review tests run) without a database.
      useFactory: () =>
        new pg.Pool({ connectionString: process.env.DATABASE_URL }),
    },
    { provide: OBJECT_STORAGE, useFactory: () => new HttpObjectStorage() },
    ApprovalService,
  ],
})
export class ReviewModule implements OnModuleDestroy {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}
  async onModuleDestroy() {
    await this.pool.end();
  }
}
