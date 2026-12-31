import { Module } from '@nestjs/common';
import { DispatcherService } from '../methodologies/dispatcher.service.js';
import { MethodologiesModule } from '../methodologies/methodologies.module.js';
import { AirportsModule } from '../reference-data/airports.module.js';
import { CalculationsController } from './calculations.controller.js';
import { CalculationsService } from './calculations.service.js';

@Module({
  imports: [MethodologiesModule, AirportsModule],
  controllers: [CalculationsController],
  providers: [CalculationsService, DispatcherService],
})
export class CalculationsModule {}
