import {
  Body,
  Controller,
  Get,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString, MaxLength } from 'class-validator';
import type { Prisma } from '../../generated/prisma/client.js';
import {
  Ctx,
  IsPhone,
  NormalizeEmail,
  Roles,
  Sanitize,
  type RequestContext,
} from '../../common/decorators/index.js';
import { MANAGEMENT_ROLES } from '../../common/roles.js';
import { PaginationQueryDto, orderBy } from '../../common/dto/pagination.dto.js';
import { paginated, skipTake } from '../../common/utils/pagination.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit-logs/audit.service.js';

class UpdateCustomerDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Sanitize(120)
  fullName?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  @NormalizeEmail()
  email?: string;
  @ApiPropertyOptional() @IsOptional() @IsPhone() phone?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  @Sanitize(2000)
  notes?: string;
}

@ApiTags('Customers')
@ApiBearerAuth()
@Roles(...MANAGEMENT_ROLES)
@Controller('admin/customers')
class CustomersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Customers (guests and registered) with booking counts',
  })
  async list(@Query() q: PaginationQueryDto) {
    const where: Prisma.CustomerWhereInput = q.search
      ? {
          OR: [
            { fullName: { contains: q.search, mode: 'insensitive' } },
            { email: { contains: q.search, mode: 'insensitive' } },
            { phone: { contains: q.search.replace(/\s/g, '') } },
          ],
        }
      : {};
    const [rows, total] = await Promise.all([
      this.prisma.customer.findMany({
        where,
        include: { _count: { select: { bookings: true } } },
        orderBy: orderBy(q, ['createdAt', 'fullName'], 'createdAt'),
        ...skipTake(q.page, q.limit),
      }),
      this.prisma.customer.count({ where }),
    ]);
    return paginated(
      rows.map((c) => ({
        ...c,
        hasAccount: !!c.userId,
        bookingCount: c._count.bookings,
      })),
      total,
      q.page,
      q.limit,
    );
  }

  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    const c = await this.prisma.customer.findUniqueOrThrow({
      where: { id },
      include: {
        bookings: {
          orderBy: { createdAt: 'desc' },
          take: 50,
          select: {
            id: true,
            reference: true,
            status: true,
            scheduledStart: true,
            quotedAmountKobo: true,
            amountPaidKobo: true,
            service: { select: { name: true } },
          },
        },
      },
    });
    return { ...c, hasAccount: !!c.userId };
  }

  @Patch(':id')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCustomerDto,
    @Ctx() ctx: RequestContext,
  ) {
    const c = await this.prisma.customer.update({ where: { id }, data: dto });
    await this.audit.log(ctx, {
      action: 'customer.updated',
      entityType: 'Customer',
      entityId: id,
      metadata: { changes: dto },
    });
    return c;
  }
}

@Module({ controllers: [CustomersController] })
export class CustomersModule {}
