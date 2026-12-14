import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';
import type { Env } from '../../config/env.validation.js';

export interface SendResult {
  status: 'SENT' | 'FAILED' | 'SKIPPED';
  provider: string;
  providerMessageId?: string;
  error?: string;
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly client?: Resend;
  private readonly from?: string;

  constructor(config: ConfigService<Env, true>) {
    const key = config.get('RESEND_API_KEY', { infer: true });
    this.from = config.get('EMAIL_FROM', { infer: true });
    if (key) this.client = new Resend(key);
  }

  isConfigured(): boolean {
    return Boolean(this.client && this.from);
  }

  /** Returns SKIPPED (never SENT) when Resend is not configured. */
  async send(msg: {
    to: string;
    subject: string;
    html: string;
    text: string;
  }): Promise<SendResult> {
    if (!this.client || !this.from) {
      return {
        status: 'SKIPPED',
        provider: 'resend',
        error: 'Email provider not configured (RESEND_API_KEY / EMAIL_FROM)',
      };
    }
    try {
      const { data, error } = await this.client.emails.send({
        from: this.from,
        to: msg.to,
        subject: msg.subject,
        html: msg.html,
        text: msg.text,
      });
      if (error)
        return {
          status: 'FAILED',
          provider: 'resend',
          error: `${error.name}: ${error.message}`,
        };
      return {
        status: 'SENT',
        provider: 'resend',
        providerMessageId: data?.id,
      };
    } catch (err) {
      this.logger.warn(`Resend request failed: ${(err as Error).message}`);
      return {
        status: 'FAILED',
        provider: 'resend',
        error: (err as Error).message,
      };
    }
  }
}
