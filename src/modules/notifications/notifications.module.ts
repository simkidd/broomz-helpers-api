import { Global, Module } from '@nestjs/common';
import { EmailModule } from '../email/email.module.js';
import { WhatsAppModule } from '../whatsapp/whatsapp.module.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';

@Global()
@Module({
  imports: [EmailModule, WhatsAppModule],
  controllers: [NotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
