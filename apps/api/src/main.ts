import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './app.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  // Interactive docs are a development aid; disabled when NODE_ENV=production.
  configureApp(app, { docs: process.env.NODE_ENV !== 'production' });
  await app.listen(Number(process.env.PORT ?? 3000));
}
void bootstrap();
