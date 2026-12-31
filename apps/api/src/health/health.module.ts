import { Module } from '@nestjs/common';
import type { AirportResolver } from '../reference-data/airport-resolver.js';
import { AIRPORTS } from '../reference-data/airports.controller.js';
import { AirportsModule } from '../reference-data/airports.module.js';
import { HealthController } from './health.controller.js';
import {
  READINESS_CHECKS,
  ReadyController,
  type ReadinessCheck,
} from './ready.controller.js';

@Module({
  imports: [AirportsModule],
  controllers: [HealthController, ReadyController],
  providers: [
    {
      provide: READINESS_CHECKS,
      inject: [AIRPORTS],
      useFactory: (airports: AirportResolver): ReadinessCheck[] => [
        {
          name: 'airports',
          check: async () => {
            if (!airports.loaded)
              throw new Error('no airport reference release loaded');
          },
        },
      ],
    },
  ],
})
export class HealthModule {}
