import dns from 'node:dns';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { env } from './backend/config/env.ts';

dns.setDefaultResultOrder('ipv4first');
import { errorHandler } from './backend/middleware/error.ts';
import attendanceRoutes from './backend/routes/attendance.ts';
import authRoutes from './backend/routes/auth.ts';
import classesRoutes from './backend/routes/classes.ts';
import delegationsRoutes from './backend/routes/delegations.ts';
import enrollmentsRoutes from './backend/routes/enrollments.ts';
import exportsRoutes from './backend/routes/exports.ts';
import healthRoutes from './backend/routes/health.ts';
import monitorsRoutes from './backend/routes/monitors.ts';
import notificationsRoutes from './backend/routes/notifications.ts';
import reportsRoutes from './backend/routes/reports.ts';
import studentsRoutes from './backend/routes/students.ts';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Scoped CORS for allowed origins without wildcard on authenticated routes
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    const allowed = new Set([
      env.appUrl,
      'http://localhost:3000',
      'http://127.0.0.1:3000',
      ...env.allowedOrigins,
    ]);
    if (origin && allowed.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '5mb' }));

  // REST API routes
  app.use('/api/health', healthRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/classes', classesRoutes);
  app.use('/api/students', studentsRoutes);
  app.use('/api/enrollments', enrollmentsRoutes);
  app.use('/api/monitors', monitorsRoutes);
  app.use('/api/delegations', delegationsRoutes);
  app.use('/api/attendance', attendanceRoutes);
  app.use('/api/reports', reportsRoutes);
  app.use('/api/exports', exportsRoutes);
  app.use('/api/notifications', notificationsRoutes);

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use(errorHandler);

  if (env.nodeEnv !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(env.port, '0.0.0.0', () => {
    console.log(`Smart Classroom Attendance server listening on http://0.0.0.0:${env.port}`);
  });
}

startServer();
