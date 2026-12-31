import type { INestApplication } from '@nestjs/common';
import { apiReference } from '@scalar/nestjs-api-reference';
import { ApiErrorFilter } from './common/errors.js';
import { buildOpenApi } from './openapi.js';

export function configureApp(
  app: INestApplication,
  opts: { docs: boolean } = { docs: true },
): void {
  app.useGlobalFilters(new ApiErrorFilter());
  if (!opts.docs) return;
  const document = buildOpenApi();
  app
    .getHttpAdapter()
    .get(
      '/openapi.json',
      (_req: unknown, res: { json: (b: unknown) => void }) =>
        res.json(document),
    );
  app.use('/docs', apiReference({ content: document }));
}
