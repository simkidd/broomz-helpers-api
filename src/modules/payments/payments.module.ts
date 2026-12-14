import { Module } from '@nestjs/common';
import { BookingsModule } from '../bookings/bookings.module.js';
import { PaystackModule } from '../paystack/paystack.module.js';
import { AdminPaymentsController, PaymentsController, PaystackWebhookController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';

@Module({
  imports: [PaystackModule, BookingsModule],
  controllers: [PaymentsController, AdminPaymentsController, PaystackWebhookController],
  providers: [PaymentsService],
  exports: [PaymentsService],
})
export class PaymentsModule {}
