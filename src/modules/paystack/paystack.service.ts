import {
  BadGatewayException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import type { Env } from '../../config/env.validation.js';
import { safeEqual } from '../../common/utils/crypto.js';

export interface PaystackTransaction {
  id: number;
  status: string; // success | failed | abandoned | ongoing | pending | reversed | queued
  reference: string;
  amount: number; // kobo
  currency: string;
  paid_at?: string | null;
  channel?: string | null;
  gateway_response?: string | null;
  customer?: { email?: string };
  metadata?: Record<string, unknown> | null;
}

interface Envelope<T> {
  status: boolean;
  message: string;
  data: T;
}

@Injectable()
export class PaystackService {
  private readonly logger = new Logger(PaystackService.name);
  private readonly secret?: string;
  private readonly baseUrl: string;

  constructor(private readonly config: ConfigService<Env, true>) {
    this.secret = config.get('PAYSTACK_SECRET_KEY', { infer: true });
    this.baseUrl = (
      config.get('PAYSTACK_BASE_URL', { infer: true }) ??
      'https://api.paystack.co'
    ).replace(/\/$/, '');
  }

  isConfigured() {
    return Boolean(this.secret);
  }

  /** "test" for sk_test_… keys, "live" for sk_live_… — the key itself selects the mode. */
  get mode(): 'test' | 'live' | 'unconfigured' {
    if (!this.secret) return 'unconfigured';
    return this.secret.startsWith('sk_live_') ? 'live' : 'test';
  }

  get callbackUrl(): string {
    const configured = this.config.get('PAYSTACK_CALLBACK_URL', {
      infer: true,
    });
    if (configured) return configured;
    return `${this.config.get('FRONTEND_URL', { infer: true }).split(',')[0].trim().replace(/\/$/, '')}/booking/confirmation`;
  }

  private async request<T>(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
  ): Promise<T> {
    if (!this.secret)
      throw new ServiceUnavailableException(
        'Online payments are not configured (PAYSTACK_SECRET_KEY is missing)',
      );
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.secret}`,
          'Content-Type': 'application/json',
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(20_000),
      });
    } catch (err) {
      this.logger.error(
        `Paystack ${method} ${path} network error: ${(err as Error).message}`,
      );
      throw new BadGatewayException(
        'Could not reach the payment provider. Please try again.',
      );
    }
    const json = (await res.json().catch(() => null)) as Envelope<T> | null;
    if (!res.ok || !json?.status) {
      this.logger.warn(
        `Paystack ${method} ${path} -> ${res.status}: ${json?.message}`,
      );
      throw new BadGatewayException(
        `Payment provider error: ${json?.message ?? res.statusText}`,
      );
    }
    return json.data;
  }

  initialize(p: {
    email: string;
    amountKobo: number;
    reference: string;
    callbackUrl: string;
    metadata: Record<string, unknown>;
  }) {
    return this.request<{
      authorization_url: string;
      access_code: string;
      reference: string;
    }>('POST', '/transaction/initialize', {
      email: p.email,
      amount: p.amountKobo,
      currency: 'NGN',
      reference: p.reference,
      callback_url: p.callbackUrl,
      metadata: p.metadata,
    });
  }

  verify(reference: string) {
    return this.request<PaystackTransaction>(
      'GET',
      `/transaction/verify/${encodeURIComponent(reference)}`,
    );
  }

  refund(p: {
    transactionReference: string;
    amountKobo: number;
    reason?: string;
  }) {
    return this.request<{
      id?: number;
      status?: string;
      transaction?: { reference?: string };
    }>('POST', '/refund', {
      transaction: p.transactionReference,
      amount: p.amountKobo,
      merchant_note: p.reason,
      customer_note: p.reason,
    });
  }

  /** HMAC-SHA512 of the raw request body with the secret key, compared in constant time. */
  verifyWebhookSignature(
    rawBody: Buffer | string | undefined,
    signature: string | undefined,
  ): boolean {
    if (!this.secret || !rawBody || !signature) return false;
    const expected = createHmac('sha512', this.secret)
      .update(rawBody)
      .digest('hex');
    return safeEqual(expected, signature.trim().toLowerCase());
  }
}
