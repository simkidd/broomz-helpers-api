import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env.validation.js';
import {
  DisabledWhatsAppProvider,
  MetaCloudWhatsAppProvider,
  WHATSAPP_PROVIDER,
} from './whatsapp.provider.js';
import { WhatsAppService } from './whatsapp.service.js';

@Module({
  providers: [
    {
      provide: WHATSAPP_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const provider = config.get('WHATSAPP_PROVIDER', { infer: true });
        const token = config.get('WHATSAPP_ACCESS_TOKEN', { infer: true });
        const phoneId = config.get('WHATSAPP_PHONE_NUMBER_ID', { infer: true });
        if (provider === 'meta' && token && phoneId) {
          return new MetaCloudWhatsAppProvider(
            token,
            phoneId,
            config.get('WHATSAPP_API_VERSION', { infer: true }),
          );
        }
        return new DisabledWhatsAppProvider();
      },
    },
    WhatsAppService,
  ],
  exports: [WhatsAppService],
})
export class WhatsAppModule {}
