import {
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  EnquiryStatus,
  NotificationType,
  type Prisma,
} from '../../generated/prisma/client.js';
import {
  Ctx,
  IsPhone,
  NormalizeEmail,
  Public,
  Roles,
  Sanitize,
  type RequestContext,
} from '../../common/decorators/index.js';
import { MANAGEMENT_ROLES } from '../../common/roles.js';
import { PaginationQueryDto, orderBy } from '../../common/dto/pagination.dto.js';
import { paginated, skipTake } from '../../common/utils/pagination.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit-logs/audit.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';

class CreateEnquiryDto {
  @ApiProperty()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  @Sanitize(120)
  name!: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  @NormalizeEmail()
  email?: string;
  @ApiProperty({ example: '09073158159' }) @IsPhone() phone!: string;
  @ApiPropertyOptional({ description: 'Service category the enquiry is about' })
  @IsOptional()
  @IsUUID()
  categoryId?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(150)
  @Sanitize(150)
  subject?: string;
  @ApiProperty()
  @IsString()
  @MinLength(5)
  @MaxLength(4000)
  @Sanitize(4000)
  message!: string;
}

class UpdateEnquiryDto {
  @ApiPropertyOptional({ enum: EnquiryStatus })
  @IsOptional()
  @IsEnum(EnquiryStatus)
  status?: EnquiryStatus;
  @ApiPropertyOptional() @IsOptional() @IsUUID() assignedToId?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  @Sanitize(4000)
  adminNotes?: string;
}

class EnquiryQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: EnquiryStatus })
  @IsOptional()
  @IsEnum(EnquiryStatus)
  status?: EnquiryStatus;
  @ApiPropertyOptional() @IsOptional() @IsUUID() categoryId?: string;
}

@Injectable()
class EnquiriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  async create(dto: CreateEnquiryDto, ctx: RequestContext) {
    const e = await this.prisma.enquiry.create({ data: dto });
    await this.audit.log(ctx, {
      action: 'enquiry.created',
      entityType: 'Enquiry',
      entityId: e.id,
      actorLabel: 'customer',
    });
    await this.notifications.sendEnquiryReceived(e);
    return {
      id: e.id,
      message:
        'Thank you — we have received your enquiry and will contact you shortly.',
    };
  }

  async list(q: EnquiryQueryDto) {
    const where: Prisma.EnquiryWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.categoryId ? { categoryId: q.categoryId } : {}),
      ...(q.search
        ? {
            OR: [
              { name: { contains: q.search, mode: 'insensitive' } },
              { message: { contains: q.search, mode: 'insensitive' } },
              { email: { contains: q.search, mode: 'insensitive' } },
              { phone: { contains: q.search.replace(/\s/g, '') } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.enquiry.findMany({
        where,
        include: {
          category: { select: { name: true, slug: true } },
          assignedTo: { select: { id: true, firstName: true, lastName: true } },
        },
        orderBy: orderBy(q, ['createdAt', 'status'], 'createdAt'),
        ...skipTake(q.page, q.limit),
      }),
      this.prisma.enquiry.count({ where }),
    ]);
    return paginated(rows, total, q.page, q.limit);
  }

  async get(id: string) {
    const e = await this.prisma.enquiry.findUnique({
      where: { id },
      include: {
        category: true,
        assignedTo: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    if (!e) throw new NotFoundException('Enquiry not found');
    return e;
  }

  async update(id: string, dto: UpdateEnquiryDto, ctx: RequestContext) {
    await this.get(id);
    const e = await this.prisma.enquiry.update({ where: { id }, data: dto });
    await this.audit.log(ctx, {
      action: 'enquiry.updated',
      entityType: 'Enquiry',
      entityId: id,
      metadata: { changes: dto },
    });
    return e;
  }
}

@ApiTags('Enquiries')
@Controller()
class EnquiriesController {
  constructor(private readonly enquiries: EnquiriesService) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('enquiries')
  @ApiOperation({ summary: 'Contact form / service enquiry (public)' })
  create(@Body() dto: CreateEnquiryDto, @Ctx() ctx: RequestContext) {
    return this.enquiries.create(dto, ctx);
  }

  @ApiBearerAuth()
  @Roles(...MANAGEMENT_ROLES)
  @Get('admin/enquiries')
  list(@Query() q: EnquiryQueryDto) {
    return this.enquiries.list(q);
  }

  @ApiBearerAuth()
  @Roles(...MANAGEMENT_ROLES)
  @Get('admin/enquiries/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.enquiries.get(id);
  }

  @ApiBearerAuth()
  @Roles(...MANAGEMENT_ROLES)
  @Patch('admin/enquiries/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEnquiryDto,
    @Ctx() ctx: RequestContext,
  ) {
    return this.enquiries.update(id, dto, ctx);
  }
}

@Module({ controllers: [EnquiriesController], providers: [EnquiriesService] })
export class EnquiriesModule {}
export { NotificationType };
