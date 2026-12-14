import { Module } from '@nestjs/common';
import { AvailabilityModule } from '../availability/availability.module.js';
import { SchedulingController } from './scheduling.controller.js';
import { SchedulingService } from './scheduling.service.js';

@Module({ imports: [AvailabilityModule], controllers: [SchedulingController], providers: [SchedulingService] })
export class SchedulingModule {}
