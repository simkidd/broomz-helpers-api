import { Module } from '@nestjs/common';
import { AvailabilityModule } from '../availability/availability.module.js';
import { AdminBookingsController, BookingsController } from './bookings.controller.js';
import { BookingsService } from './bookings.service.js';
import { RemindersService } from './reminders.service.js';

@Module({
  imports: [AvailabilityModule],
  controllers: [BookingsController, AdminBookingsController],
  providers: [BookingsService, RemindersService],
  exports: [BookingsService],
})
export class BookingsModule {}
