import { AdminModule } from './admin/admin.module.js';
import { AuthModule } from './common/auth/auth.module.js';
import { Module } from '@nestjs/common';
import { AirportsModule } from './reference-data/airports.module.js';
import { CalculationsModule } from './calculations/calculations.module.js';
import { ReviewModule } from './review/review.module.js';
import { HealthModule } from './health/health.module.js';
import { MethodologiesModule } from './methodologies/methodologies.module.js';

@Module({
  imports: [
    AuthModule,
    AdminModule,
    HealthModule,
    CalculationsModule,
    MethodologiesModule,
    AirportsModule,
    ReviewModule,
  ],
})
export class AppModule {}
