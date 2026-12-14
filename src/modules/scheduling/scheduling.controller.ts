import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsEnum, IsOptional, IsUUID, Matches } from 'class-validator';
import {
  CurrentUser,
  Roles,
  type AuthUser,
} from '../../common/decorators/index.js';
import { MANAGEMENT_ROLES, STAFF_ROLES } from '../../common/roles.js';
import { SchedulingService } from './scheduling.service.js';

class CalendarQueryDto {
  @ApiProperty({ enum: ['day', 'week', 'month'] })
  @IsEnum(['day', 'week', 'month'])
  view!: 'day' | 'week' | 'month';
  @ApiProperty({
    example: '2026-12-21',
    description: 'Any date inside the period',
  })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() serviceId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() staffProfileId?: string;
}

@ApiTags('Scheduling')
@ApiBearerAuth()
@Controller('admin/scheduling')
export class SchedulingController {
  constructor(private readonly scheduling: SchedulingService) {}

  @Roles(...STAFF_ROLES)
  @Get('calendar')
  @ApiOperation({
    summary:
      'Bookings by day / week / month plus working hours and blocked dates (staff see only their own)',
  })
  calendar(@Query() q: CalendarQueryDto, @CurrentUser() user: AuthUser) {
    return this.scheduling.calendar(
      q.view,
      q.date,
      { serviceId: q.serviceId, staffProfileId: q.staffProfileId },
      user,
    );
  }

  @Roles(...MANAGEMENT_ROLES)
  @Get('bookings/:bookingId/available-staff')
  @ApiOperation({
    summary:
      'Which staff can take this booking (working hours + no conflicting assignment)',
  })
  availableStaff(@Param('bookingId', ParseUUIDPipe) id: string) {
    return this.scheduling.availableStaff(id);
  }
}
