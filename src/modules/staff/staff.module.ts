import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { RoleName, type Prisma } from '../../generated/prisma/client.js';
import {
  Ctx,
  IsPhone,
  NormalizeEmail,
  Roles,
  Sanitize,
  type RequestContext,
} from '../../common/decorators/index.js';
import { ADMIN_ROLES, MANAGEMENT_ROLES } from '../../common/roles.js';
import { PaginationQueryDto, orderBy } from '../../common/dto/pagination.dto.js';
import { paginated, skipTake } from '../../common/utils/pagination.js';
import { hashPassword } from '../../common/utils/crypto.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit-logs/audit.service.js';
import { AvailabilityModule } from '../availability/availability.module.js';
import { AvailabilityService } from '../availability/availability.service.js';
import { PASSWORD_MESSAGE, PASSWORD_RULE } from '../auth/dto/auth.dto.js';
import {
  ReplaceRulesDto,
  CreateBlockedDateDto,
} from '../availability/dto/availability.dto.js';

class CreateStaffDto {
  @ApiProperty() @IsEmail() @NormalizeEmail() email!: string;
  @ApiProperty()
  @IsString()
  @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE })
  password!: string;
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  @Sanitize(60)
  firstName!: string;
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  @Sanitize(60)
  lastName!: string;
  @ApiPropertyOptional() @IsOptional() @IsPhone() phone?: string;
  @ApiPropertyOptional({
    enum: ['STAFF', 'OPERATIONS_MANAGER'],
    default: 'STAFF',
  })
  @IsOptional()
  @IsIn(['STAFF', 'OPERATIONS_MANAGER'])
  role?: 'STAFF' | 'OPERATIONS_MANAGER';
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Sanitize(80)
  jobTitle?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(30)
  @Sanitize(30)
  employeeCode?: string;
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  skills?: string[];
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isBookable?: boolean;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  @Sanitize(2000)
  notes?: string;
}

class UpdateStaffDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  @Sanitize(60)
  firstName?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  @Sanitize(60)
  lastName?: string;
  @ApiPropertyOptional() @IsOptional() @IsPhone() phone?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Sanitize(80)
  jobTitle?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(30)
  @Sanitize(30)
  employeeCode?: string;
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  skills?: string[];
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isBookable?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  @Sanitize(2000)
  notes?: string;
}

class StaffQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() isBookable?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() isActive?: string;
}

const include = {
  user: {
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      phone: true,
      isActive: true,
      lastLoginAt: true,
      role: { select: { name: true } },
    },
  },
} satisfies Prisma.StaffProfileInclude;

@Injectable()
class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly availability: AvailabilityService,
  ) {}

  async list(q: StaffQueryDto) {
    const where: Prisma.StaffProfileWhereInput = {
      ...(q.isBookable !== undefined
        ? { isBookable: q.isBookable === 'true' }
        : {}),
      ...(q.isActive !== undefined
        ? { user: { isActive: q.isActive === 'true' } }
        : {}),
      ...(q.search
        ? {
            OR: [
              {
                user: {
                  firstName: { contains: q.search, mode: 'insensitive' },
                },
              },
              {
                user: { lastName: { contains: q.search, mode: 'insensitive' } },
              },
              { jobTitle: { contains: q.search, mode: 'insensitive' } },
              { user: { email: { contains: q.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.staffProfile.findMany({
        where,
        include,
        orderBy:
          q.sortBy === 'createdAt'
            ? orderBy(q, ['createdAt'], 'createdAt')
            : { user: { firstName: 'asc' } },
        ...skipTake(q.page, q.limit),
      }),
      this.prisma.staffProfile.count({ where }),
    ]);
    return paginated(rows, total, q.page, q.limit);
  }

  async get(id: string) {
    const s = await this.prisma.staffProfile.findUnique({
      where: { id },
      include,
    });
    if (!s) throw new NotFoundException('Staff member not found');
    return s;
  }

  async create(dto: CreateStaffDto, ctx: RequestContext) {
    if (await this.prisma.user.findUnique({ where: { email: dto.email } }))
      throw new ConflictException('A user with this email already exists');
    if (
      dto.employeeCode &&
      (await this.prisma.staffProfile.findUnique({
        where: { employeeCode: dto.employeeCode },
      }))
    )
      throw new ConflictException('Employee code already in use');
    const role = await this.prisma.role.findUniqueOrThrow({
      where: { name: dto.role ?? RoleName.STAFF },
    });
    const profile = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: dto.email,
          passwordHash: await hashPassword(dto.password),
          firstName: dto.firstName,
          lastName: dto.lastName,
          phone: dto.phone,
          roleId: role.id,
        },
      });
      return tx.staffProfile.create({
        data: {
          userId: user.id,
          jobTitle: dto.jobTitle,
          employeeCode: dto.employeeCode,
          skills: dto.skills ?? [],
          isBookable: dto.isBookable ?? true,
          notes: dto.notes,
        },
        include,
      });
    });
    await this.audit.log(ctx, {
      action: 'staff.created',
      entityType: 'StaffProfile',
      entityId: profile.id,
      metadata: { email: dto.email, role: role.name },
    });
    return profile;
  }

  async update(id: string, dto: UpdateStaffDto, ctx: RequestContext) {
    const existing = await this.get(id);
    const { firstName, lastName, phone, isActive, ...profile } = dto;
    if (isActive === false && existing.user.id === ctx.user?.id)
      throw new BadRequestException('You cannot deactivate your own account');
    const updated = await this.prisma.$transaction(async (tx) => {
      if (
        firstName !== undefined ||
        lastName !== undefined ||
        phone !== undefined ||
        isActive !== undefined
      ) {
        await tx.user.update({
          where: { id: existing.user.id },
          data: { firstName, lastName, phone, isActive },
        });
        if (isActive === false)
          await tx.refreshToken.updateMany({
            where: { userId: existing.user.id, revokedAt: null },
            data: { revokedAt: new Date() },
          });
      }
      return tx.staffProfile.update({ where: { id }, data: profile, include });
    });
    await this.audit.log(ctx, {
      action: isActive === false ? 'staff.deactivated' : 'staff.updated',
      entityType: 'StaffProfile',
      entityId: id,
      metadata: { changes: dto },
    });
    return updated;
  }

  async schedule(id: string, from?: string, to?: string) {
    await this.get(id);
    return this.prisma.bookingAssignment.findMany({
      where: {
        staffProfileId: id,
        releasedAt: null,
        ...(from || to
          ? {
              startsAt: {
                ...(from ? { gte: new Date(`${from}T00:00:00Z`) } : {}),
                ...(to ? { lt: new Date(`${to}T00:00:00Z`) } : {}),
              },
            }
          : {}),
      },
      orderBy: { startsAt: 'asc' },
      include: {
        booking: {
          select: {
            id: true,
            reference: true,
            status: true,
            contactName: true,
            addressLine: true,
            service: { select: { name: true } },
          },
        },
      },
    });
  }

  availabilityOf(id: string) {
    return Promise.all([
      this.availability.listRules('STAFF', id),
      this.availability.listBlocked({ scope: 'STAFF', staffProfileId: id }),
    ]).then(([rules, blockedDates]) => ({ rules, blockedDates }));
  }
}

@ApiTags('Staff')
@ApiBearerAuth()
@Roles(...MANAGEMENT_ROLES)
@Controller('admin/staff')
class StaffController {
  constructor(
    private readonly staff: StaffService,
    private readonly availability: AvailabilityService,
  ) {}

  @Get() list(@Query() q: StaffQueryDto) {
    return this.staff.list(q);
  }
  @Get(':id') get(@Param('id', ParseUUIDPipe) id: string) {
    return this.staff.get(id);
  }
  @Post()
  @Roles(...ADMIN_ROLES)
  @ApiOperation({ summary: 'Create a staff account + profile (Admin+)' })
  create(@Body() dto: CreateStaffDto, @Ctx() ctx: RequestContext) {
    return this.staff.create(dto, ctx);
  }
  @Patch(':id') @Roles(...ADMIN_ROLES) update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateStaffDto,
    @Ctx() ctx: RequestContext,
  ) {
    return this.staff.update(id, dto, ctx);
  }

  @Get(':id/schedule')
  @ApiOperation({
    summary:
      'Active assignments for a staff member (optional ?from=&to= YYYY-MM-DD)',
  })
  schedule(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.staff.schedule(id, from, to);
  }

  @Get(':id/availability')
  @ApiOperation({ summary: 'Working days/hours and blocked dates' })
  availabilityOf(@Param('id', ParseUUIDPipe) id: string) {
    return this.staff.availabilityOf(id);
  }

  @Put(':id/availability')
  @ApiOperation({
    summary:
      'Replace weekly working days/hours. Empty list = follows business hours.',
  })
  setAvailability(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReplaceRulesDto,
    @Ctx() ctx: RequestContext,
  ) {
    return this.availability.replaceRules('STAFF', id, dto, ctx);
  }

  @Post(':id/blocked-dates')
  @ApiOperation({ summary: 'Block a day/time (leave, training)' })
  block(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: Omit<CreateBlockedDateDto, 'scope' | 'staffProfileId'>,
    @Ctx() ctx: RequestContext,
  ) {
    return this.availability.createBlocked(
      { ...(dto as CreateBlockedDateDto), scope: 'STAFF', staffProfileId: id },
      ctx,
    );
  }
}

@Module({
  imports: [AvailabilityModule],
  controllers: [StaffController],
  providers: [StaffService],
})
export class StaffModule {}
