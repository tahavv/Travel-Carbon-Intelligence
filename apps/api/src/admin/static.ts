import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { INestApplication } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import type { NestExpressApplication } from '@nestjs/platform-express';

// Source layout (src/admin) and the tsup bundle (dist/main.js) sit at different depths.
const here = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
const dist =
  [here('../../../admin/dist'), here('../../admin/dist')].find((d) =>
    existsSync(`${d}/index.html`),
  ) ?? here('../../../admin/dist');

// Serves the built console at /admin/* (SPA fallback to index.html) only when ADMIN_CONSOLE=on.
// /admin/auth/* is left to the API controller.
export function mountConsole(app: INestApplication, root = dist): void {
  if (process.env.ADMIN_CONSOLE !== 'on') return;
  const web = app as NestExpressApplication;
  web.use('/admin', (req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/auth/')) return next();
    res.setHeader('Content-Security-Policy', "default-src 'self'");
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
  web.useStaticAssets(root, { prefix: '/admin/', index: false });
  web.use('/admin', (req: Request, res: Response, next: NextFunction) => {
    if (
      req.method !== 'GET' ||
      req.path.startsWith('/auth/') ||
      !existsSync(`${root}/index.html`)
    )
      return next();
    res.sendFile('index.html', { root });
  });
}
