import { Module } from '@nestjs/common';
import { createPool } from '../common/db/db.js';
import { AirportResolver } from './airport-resolver.js';
import { loadLatestAirports } from './airport-store.js';
import { AIRPORTS, AirportsController } from './airports.controller.js';

@Module({
  controllers: [AirportsController],
  providers: [
    {
      provide: AIRPORTS,
      useFactory: async () => {
        const pool = createPool();
        try {
          const { release, airports } = await loadLatestAirports(pool);
          return new AirportResolver(airports, release);
        } finally {
          await pool.end();
        }
      },
    },
  ],
  exports: [AIRPORTS],
})
export class AirportsModule {}
