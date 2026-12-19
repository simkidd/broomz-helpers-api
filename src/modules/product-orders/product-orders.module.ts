import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { PaystackModule } from '../paystack/paystack.module.js';
import { ProductOrdersController } from './product-orders.controller.js';
import { ProductOrdersService } from './product-orders.service.js';

@Module({
  imports: [NotificationsModule, PaystackModule],
  controllers: [ProductOrdersController],
  providers: [ProductOrdersService],
})
export class ProductOrdersModule {}
