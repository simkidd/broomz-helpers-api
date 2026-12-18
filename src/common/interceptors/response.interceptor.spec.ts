import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { firstValueFrom, of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { ResponseInterceptor } from './response.interceptor.js';

describe('ResponseInterceptor', () => {
  it('wraps successful handler data with the HTTP status and timestamp', async () => {
    const data = { id: 'booking-1' };
    const context = {
      switchToHttp: () => ({
        getResponse: () => ({ statusCode: 201 }),
      }),
    } as ExecutionContext;
    const next: CallHandler<typeof data> = { handle: () => of(data) };

    const result = await firstValueFrom(
      new ResponseInterceptor().intercept(context, next),
    );

    expect(result).toMatchObject({
      success: true,
      statusCode: 201,
      message: 'Request successful',
      data,
    });
    expect(Number.isNaN(Date.parse(result.timestamp))).toBe(false);
  });
});
