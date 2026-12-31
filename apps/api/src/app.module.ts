import { Module } from '@nestjs/common';
import { CalculationsModule } from './calculations/calculations.module.js';
import { HealthModule } from './health/health.module.js';

@Module({ imports: [HealthModule, CalculationsModule] })
export class AppModule {}
