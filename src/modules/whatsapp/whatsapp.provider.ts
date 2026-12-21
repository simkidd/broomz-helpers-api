import { Logger } from '@nestjs/common';

export interface WhatsAppMessage {
  /** Recipient in international digits-only format, e.g. 2349073158159 */
  to: string;
  /** Free-form text — only deliverable inside WhatsApp's 24h customer-service window. */
  text: string;
  /** Approved template (required by WhatsApp for business-initiated messages). */
  template?: { name: string; language: string; params: string[] };
}

export interface WhatsAppSendResult {
  status: 'SENT' | 'FAILED' | 'SKIPPED';
  provider: string;
  providerMessageId?: string;
  error?: string;
}

/** Swap implementations (Meta Cloud API, Twilio, a BSP, …) without touching callers. */
export interface WhatsAppProvider {
  readonly name: string;
  isConfigured(): boolean;
  send(message: WhatsAppMessage): Promise<WhatsAppSendResult>;
}

export const WHATSAPP_PROVIDER = Symbol('WHATSAPP_PROVIDER');

/** Used when no provider is configured. It never claims to have sent anything. */
export class DisabledWhatsAppProvider implements WhatsAppProvider {
  readonly name = 'disabled';
  isConfigured() {
    return false;
  }
  async send(): Promise<WhatsAppSendResult> {
    return {
      status: 'SKIPPED',
      provider: this.name,
      error: 'WhatsApp provider not configured',
    };
  }
}

/** WhatsApp Business Cloud API (Meta). https://developers.facebook.com/docs/whatsapp/cloud-api */
export class MetaCloudWhatsAppProvider implements WhatsAppProvider {
  readonly name = 'meta-cloud-api';
  private readonly logger = new Logger(MetaCloudWhatsAppProvider.name);

  constructor(
    private readonly accessToken: string,
    private readonly phoneNumberId: string,
    private readonly apiVersion = 'v21.0',
  ) {}

  isConfigured() {
    return Boolean(this.accessToken && this.phoneNumberId);
  }

  async send(message: WhatsAppMessage): Promise<WhatsAppSendResult> {
    const body = message.template
      ? {
          messaging_product: 'whatsapp',
          to: message.to,
          type: 'template',
          template: {
            name: message.template.name,
            language: { code: message.template.language },
            components: message.template.params.length
              ? [
                  {
                    type: 'body',
                    parameters: message.template.params.map((text) => ({
                      type: 'text',
                      text,
                    })),
                  },
                ]
              : [],
          },
        }
      : {
          messaging_product: 'whatsapp',
          to: message.to,
          type: 'text',
          text: { body: message.text, preview_url: false },
        };

    try {
      const res = await fetch(
        `https://graph.facebook.com/${this.apiVersion}/${this.phoneNumberId}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(15_000),
        },
      );
      const json = (await res.json().catch(() => ({}))) as {
        messages?: { id: string }[];
        error?: { message?: string; code?: number };
      };
      if (!res.ok) {
        return {
          status: 'FAILED',
          provider: this.name,
          error: `WhatsApp API ${res.status}: ${json.error?.message ?? 'request failed'}`,
        };
      }
      return {
        status: 'SENT',
        provider: this.name,
        providerMessageId: json.messages?.[0]?.id,
      };
    } catch (err) {
      this.logger.warn(`WhatsApp request failed: ${(err as Error).message}`);
      return {
        status: 'FAILED',
        provider: this.name,
        error: (err as Error).message,
      };
    }
  }
}
