import { Inject, Module, type OnModuleDestroy } from '@nestjs/common';
import pg from 'pg';
import { PG_POOL } from '../review/review.tokens.js';
import { AuthController } from './auth.controller.js';

@Module({
  controllers: [AuthController],
  providers: [
    {
      provide: PG_POOL, // lazy connect, like the other modules
      useFactory: () =>
        new pg.Pool({ connectionString: process.env.DATABASE_URL }),
    },
  ],
})
export class AdminModule implements OnModuleDestroy {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}
  async onModuleDestroy() {
    await this.pool.end();
  }
}
