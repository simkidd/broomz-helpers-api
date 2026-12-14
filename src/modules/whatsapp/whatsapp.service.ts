import { Inject, Injectable } from '@nestjs/common';
import { toWhatsAppNumber } from '../../common/utils/text.js';
import {
  WHATSAPP_PROVIDER,
  type WhatsAppProvider,
  type WhatsAppSendResult,
} from './whatsapp.provider.js';

@Injectable()
export class WhatsAppService {
  constructor(
    @Inject(WHATSAPP_PROVIDER) private readonly provider: WhatsAppProvider,
  ) {}

  get providerName() {
    return this.provider.name;
  }

  isConfigured() {
    return this.provider.isConfigured();
  }

  async send(
    phone: string,
    text: string,
    template?: { name: string; language: string; params: string[] },
  ): Promise<WhatsAppSendResult> {
    const to = toWhatsAppNumber(phone);
    if (!to)
      return {
        status: 'FAILED',
        provider: this.provider.name,
        error: `Invalid phone number: ${phone}`,
      };
    return this.provider.send({ to, text, template });
  }
}
