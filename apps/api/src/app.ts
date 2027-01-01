import type { INestApplication } from '@nestjs/common';
import { apiReference } from '@scalar/nestjs-api-reference';
import { requestLogger, type LogWriter } from './common/logging.js';
import { ApiErrorFilter } from './common/errors.js';
import { buildOpenApi } from './openapi.js';
import { mountConsole } from './admin/static.js';

export function configureApp(
  app: INestApplication,
  opts: { docs: boolean; locked?: boolean; log?: LogWriter } = { docs: true },
): void {
  app.use(requestLogger(opts.log));
  app.useGlobalFilters(new ApiErrorFilter());
  mountConsole(app);
  if (!opts.docs) return;
  // locked (production): public endpoints only, same-origin, no credential kept or prefilled.
  const document = buildOpenApi({ internal: !opts.locked });
  app
    .getHttpAdapter()
    .get(
      '/openapi.json',
      (_req: unknown, res: { json: (b: unknown) => void }) =>
        res.json(document),
    );
  app.use(
    '/docs',
    apiReference({ content: document, ...referenceMode(opts.locked) }),
  );
}

function referenceMode(locked?: boolean) {
  if (locked)
    return {
      persistAuth: false,
      hideClientButton: true,
      isEditable: false,
      hideDownloadButton: true,
      telemetry: false,
    };
  // Development: credentials come from the local .env (DEV_*), empty = unset; typed ones persist.
  const apiKey = process.env.DEV_API_KEY;
  const internal = process.env.DEV_INTERNAL_TOKEN;
  return {
    persistAuth: true,
    ...(apiKey || internal
      ? {
          authentication: {
            preferredSecurityScheme: apiKey ? 'apiKey' : 'internalToken',
            securitySchemes: {
              ...(apiKey && { apiKey: { token: apiKey } }),
              ...(internal && { internalToken: { value: internal } }),
            },
          },
        }
      : {}),
  };
}
