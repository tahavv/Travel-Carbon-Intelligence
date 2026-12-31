import { Module } from '@nestjs/common';
import { CalculationsModule } from './calculations/calculations.module.js';
import { HealthModule } from './health/health.module.js';
import { MethodologiesModule } from './methodologies/methodologies.module.js';

@Module({ imports: [HealthModule, CalculationsModule, MethodologiesModule] })
export class AppModule {}
