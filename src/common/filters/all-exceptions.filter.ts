import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Prisma } from '../../generated/prisma/client.js';

/**
 * One error shape for the whole API:
 * { statusCode, error, message, details?, path, timestamp, requestId }
 * Internal errors never leak stack traces or SQL to clients.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request & { id?: string }>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Internal server error';
    let error = 'Internal Server Error';
    let details: unknown;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') message = body;
      else {
        const b = body as Record<string, unknown>;
        message = (b.message as string | string[]) ?? exception.message;
        error = (b.error as string) ?? exception.name;
        if (b.details) details = b.details;
      }
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      switch (exception.code) {
        case 'P2002':
          status = HttpStatus.CONFLICT;
          error = 'Conflict';
          message = `A record with the same ${this.target(exception)} already exists`;
          break;
        case 'P2025':
          status = HttpStatus.NOT_FOUND;
          error = 'Not Found';
          message = 'Record not found';
          break;
        case 'P2003':
          status = HttpStatus.CONFLICT;
          error = 'Conflict';
          message =
            'This record is referenced by other data or references a record that does not exist';
          break;
        default:
          this.logger.error(`Prisma ${exception.code}: ${exception.message}`);
      }
    } else if (isEntityTooLarge(exception)) {
      status = HttpStatus.PAYLOAD_TOO_LARGE;
      error = 'Payload Too Large';
      message = 'Request body is too large';
    } else {
      this.logger.error(
        exception instanceof Error
          ? (exception.stack ?? exception.message)
          : String(exception),
      );
    }

    if (status >= 500 && error === 'Internal Server Error')
      message = 'Internal server error';

    res.status(status).json({
      statusCode: status,
      error,
      message,
      ...(details ? { details } : {}),
      path: req.originalUrl ?? req.url,
      timestamp: new Date().toISOString(),
      requestId: (req.headers['x-request-id'] as string | undefined) ?? req.id,
    });
  }

  private target(e: Prisma.PrismaClientKnownRequestError): string {
    const t = (e.meta as { target?: string[] | string } | undefined)?.target;
    return Array.isArray(t) ? t.join(', ') : (t ?? 'value');
  }
}

function isEntityTooLarge(e: unknown): boolean {
  return (
    typeof e === 'object' &&
    e !== null &&
    (e as { type?: string }).type === 'entity.too.large'
  );
}
