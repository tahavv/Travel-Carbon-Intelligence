import { Module } from '@nestjs/common';
import { HealthController } from './health.controller.js';
import { READINESS_CHECKS, ReadyController } from './ready.controller.js';

@Module({
  controllers: [HealthController, ReadyController],
  providers: [{ provide: READINESS_CHECKS, useValue: [] }],
})
export class HealthModule {}
