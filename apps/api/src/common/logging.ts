import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { metrics } from './metrics.js';

export type LogWriter = (line: string) => void;

// One JSON line per request. Never logs headers, query strings or bodies, so API keys,
// internal tokens and request payloads cannot leak through logs.
export function requestLogger(
  write: LogWriter | undefined = process.env.LOG_REQUESTS === 'off'
    ? undefined
    : (l) => process.stdout.write(l + '\n'),
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const given = req.header('x-request-id');
    const id = given && /^[\w.-]{1,64}$/.test(given) ? given : randomUUID();
    res.setHeader('x-request-id', id);
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      const route = (req.route?.path as string | undefined) ?? 'unmatched';
      metrics.inc('http_requests_total', {
        route,
        status: String(res.statusCode),
      });
      metrics.inc('http_request_duration_ms_sum', { route }, ms);
      metrics.inc('http_request_duration_ms_count', { route });
      write?.(
        JSON.stringify({
          ts: new Date().toISOString(),
          level: res.statusCode >= 500 ? 'error' : 'info',
          request_id: id,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          duration_ms: Math.round(ms * 10) / 10,
          error_code: res.locals.errorCode,
          calculation_id: res.locals.calculationId,
          client_id: (req as { clientId?: string }).clientId,
        }),
      );
    });
    next();
  };
}
