import './common/load-env.js';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { assertProductionConfig } from './common/config.js';
import { configureApp } from './app.js';

async function bootstrap(): Promise<void> {
  if (process.env.NODE_ENV === 'production') assertProductionConfig();
  const app = await NestFactory.create(AppModule);
  // Interactive docs are a development aid; disabled when NODE_ENV=production.
  // Behind a reverse proxy set TRUST_PROXY (e.g. 1) so rate limits use the client IP, not the proxy's.
  if (process.env.TRUST_PROXY)
    app
      .getHttpAdapter()
      .getInstance()
      .set(
        'trust proxy',
        Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY,
      );
  configureApp(app, { docs: process.env.NODE_ENV !== 'production' });
  await app.listen(Number(process.env.PORT ?? 3000));
}
void bootstrap();
