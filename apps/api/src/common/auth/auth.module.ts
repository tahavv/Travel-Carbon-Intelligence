import { Inject, Module, type OnModuleDestroy } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import pg from 'pg';
import { PG_POOL } from '../../review/review.tokens.js';
import { ApiAccessGuard } from './api-key.guard.js';

@Module({
  providers: [
    {
      provide: PG_POOL, // lazy connect: no database needed until the first authenticated request
      useFactory: () =>
        new pg.Pool({ connectionString: process.env.DATABASE_URL }),
    },
    { provide: APP_GUARD, useClass: ApiAccessGuard },
  ],
})
export class AuthModule implements OnModuleDestroy {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}
  async onModuleDestroy() {
    await this.pool.end();
  }
}
