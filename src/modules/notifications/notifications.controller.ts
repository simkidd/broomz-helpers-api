import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsEnum, IsOptional, IsUUID } from 'class-validator';
import {
  NotificationChannel,
  NotificationStatus,
  NotificationType,
  type Prisma,
} from '../../generated/prisma/client.js';
import { Roles } from '../../common/decorators/index.js';
import { MANAGEMENT_ROLES } from '../../common/roles.js';
import { PaginationQueryDto } from '../../common/dto/pagination.dto.js';
import { paginated, skipTake } from '../../common/utils/pagination.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { NotificationsService } from './notifications.service.js';

class NotificationQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: NotificationChannel })
  @IsOptional()
  @IsEnum(NotificationChannel)
  channel?: NotificationChannel;
  @ApiPropertyOptional({ enum: NotificationStatus })
  @IsOptional()
  @IsEnum(NotificationStatus)
  status?: NotificationStatus;
  @ApiPropertyOptional({ enum: NotificationType })
  @IsOptional()
  @IsEnum(NotificationType)
  type?: NotificationType;
  @ApiPropertyOptional() @IsOptional() @IsUUID() bookingId?: string;
}

@ApiTags('Notifications')
@ApiBearerAuth()
@Roles(...MANAGEMENT_ROLES)
@Controller('admin/notifications')
export class NotificationsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      'Notification log (SENT / FAILED / SKIPPED when a provider is not configured)',
  })
  async list(@Query() q: NotificationQueryDto) {
    const where: Prisma.NotificationWhereInput = {
      ...(q.channel ? { channel: q.channel } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.type ? { type: q.type } : {}),
      ...(q.bookingId ? { bookingId: q.bookingId } : {}),
      ...(q.search
        ? { recipient: { contains: q.search, mode: 'insensitive' } }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: q.sortOrder },
        ...skipTake(q.page, q.limit),
      }),
      this.prisma.notification.count({ where }),
    ]);
    return paginated(rows, total, q.page, q.limit);
  }

  @Post(':id/retry')
  @ApiOperation({ summary: 'Retry a failed or skipped notification' })
  retry(@Param('id', ParseUUIDPipe) id: string) {
    return this.notifications.retry(id);
  }
}
