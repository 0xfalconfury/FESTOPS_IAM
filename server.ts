import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import helmet from 'helmet';
import path from 'path';
import { fileURLToPath } from 'url';
import { auditRouter } from './src/server/routes/audit.routes.ts';
import { authRouter } from './src/server/routes/auth.routes.ts';
import { festsRouter } from './src/server/routes/fests.routes.ts';
import { portalRouter } from './src/server/routes/portal.routes.ts';
import { rbacRouter } from './src/server/routes/rbac.routes.ts';
import { shiftsRouter } from './src/server/routes/shifts.routes.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    })
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'festops-iam' });
  });

  app.use('/api/audit', auditRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/fests', festsRouter);
  app.use('/api/portal', portalRouter);
  app.use('/api/rbac', rbacRouter);
  app.use('/api/shifts', shiftsRouter);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output missing.');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`FestOps IAM server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to boot server:', err);
  process.exit(1);
});
