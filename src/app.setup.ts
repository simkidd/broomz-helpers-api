import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import helmet from 'helmet';
import type { NextFunction, Request, Response } from 'express';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { ResponseInterceptor } from './common/interceptors/response.interceptor.js';
import type { Env } from './config/env.validation.js';

/** Shared by main.ts and the e2e tests so tests exercise the real HTTP pipeline. */
export function configureApp(
  app: INestApplication,
  opts: { swagger?: boolean } = {},
) {
  const config = app.get(ConfigService<Env, true>);

  app.use(
    (req: Request & { id?: string }, res: Response, next: NextFunction) => {
      req.id =
        (req.headers['x-request-id'] as string | undefined)?.slice(0, 100) ||
        randomUUID();
      res.setHeader('x-request-id', req.id);
      next();
    },
  );
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

  const origins = config
    .get('FRONTEND_URL', { infer: true })
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean);
  app.enableCors({
    origin: origins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id'],
    maxAge: 600,
  });

  app.setGlobalPrefix(config.get('API_PATH', { infer: true }));
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(new ResponseInterceptor());
  app.enableShutdownHooks();

  if (opts.swagger !== false) {
    const doc = new DocumentBuilder()
      .setTitle('Broomz Helpers API')
      .setDescription(
        'REST API for Broomz Empire Limited (Broomz Helpers) — bookings, scheduling, payments and administration.\n\n' +
          '**Money:** all amounts are integers in kobo (₦1 = 100 kobo).\n\n' +
          '**Success:** `{ success, statusCode, message, data, timestamp }`.\n\n' +
          '**Errors:** `{ statusCode, error, message, details?, path, timestamp, requestId }`.\n\n' +
          '**Pagination:** `?page=&limit=&search=&sortBy=&sortOrder=` → `data: { data, meta: { page, limit, total, totalPages, hasNext, hasPrev } }` inside the success response.',
      )
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    SwaggerModule.setup(
      config.get('API_PATH', { infer: true }) + '/docs',
      app,
      SwaggerModule.createDocument(app, doc),
      {
        swaggerOptions: { persistAuthorization: true },
      },
    );
  }
}
