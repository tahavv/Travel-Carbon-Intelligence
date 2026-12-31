import { Module } from '@nestjs/common';
import {
  MethodologiesController,
  REGISTRY,
} from './methodologies.controller.js';
import { defaultRegistryPath, loadRegistry } from './registry-loader.js';

@Module({
  controllers: [MethodologiesController],
  providers: [
    {
      provide: REGISTRY,
      useFactory: () => loadRegistry(defaultRegistryPath()),
    },
  ],
  exports: [REGISTRY],
})
export class MethodologiesModule {}
