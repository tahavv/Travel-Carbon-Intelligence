import type { INestApplication } from '@nestjs/common';
import { apiReference } from '@scalar/nestjs-api-reference';
import { requestLogger, type LogWriter } from './common/logging.js';
import { ApiErrorFilter } from './common/errors.js';
import { buildOpenApi } from './openapi.js';
import { mountConsole } from './admin/static.js';
import { MAX_UPLOAD_BYTES } from './review/uploads.js';
import type { NestExpressApplication } from '@nestjs/platform-express';

export function configureApp(
  app: INestApplication,
  opts: { docs: boolean; locked?: boolean; log?: LogWriter } = { docs: true },
): void {
  // Source uploads arrive as base64 JSON (up to MAX_UPLOAD_BYTES), far over Express's 100 kB default.
  // Only this one route gets the large limit; every other route keeps the default parser.
  (app as NestExpressApplication).useBodyParser('json', {
    limit: Math.ceil((MAX_UPLOAD_BYTES() * 4) / 3) + 4096,
    type: (req: {
      method?: string;
      url?: string;
      headers: Record<string, unknown>;
    }) =>
      req.method === 'POST' &&
      req.url?.split('?')[0] === '/internal/sources' &&
      String(req.headers['content-type'] ?? '').includes('json'),
  });
  // Registering a JSON parser by hand switches Nest's default one off, so add it back.
  (app as NestExpressApplication).useBodyParser('json', { limit: '100kb' });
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
