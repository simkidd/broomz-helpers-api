import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID } from 'class-validator';
import { Roles } from '../../common/decorators/index.js';
import { RoleName } from '../../generated/prisma/client.js';
import { PaginationQueryDto } from '../../common/dto/pagination.dto.js';
import { paginated, skipTake } from '../../common/utils/pagination.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';

class AuditLogQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() action?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() entityType?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() entityId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() actorId?: string;
}

@ApiTags('Audit Logs')
@ApiBearerAuth()
@Roles(RoleName.SUPER_ADMIN)
@Controller('admin/audit-logs')
export class AuditLogsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({ summary: 'List audit log entries (Admin+)' })
  async list(@Query() q: AuditLogQueryDto) {
    const where: Prisma.AuditLogWhereInput = {
      ...(q.action ? { action: { startsWith: q.action } } : {}),
      ...(q.entityType ? { entityType: q.entityType } : {}),
      ...(q.entityId ? { entityId: q.entityId } : {}),
      ...(q.actorId ? { actorId: q.actorId } : {}),
      ...(q.search
        ? {
            OR: [
              { action: { contains: q.search, mode: 'insensitive' } },
              { actorLabel: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const sortable = ['createdAt', 'action', 'entityType'];
    const [rows, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: {
          [q.sortBy && sortable.includes(q.sortBy) ? q.sortBy : 'createdAt']:
            q.sortOrder,
        },
        ...skipTake(q.page, q.limit),
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return paginated(rows, total, q.page, q.limit);
  }
}
