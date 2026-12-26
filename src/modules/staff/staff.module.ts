import { Module } from '@nestjs/common';
import { AvailabilityModule } from '../availability/availability.module.js';
import { StaffController } from './staff.controller.js';
import { StaffService } from './staff.service.js';

@Module({
  imports: [AvailabilityModule],
  controllers: [StaffController],
  providers: [StaffService],
})
export class StaffModule {}
