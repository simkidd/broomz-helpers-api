import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { RoleName, type Prisma } from '../../generated/prisma/client.js';
import type { RequestContext } from '../../common/decorators/index.js';
import { orderBy } from '../../common/dto/pagination.dto.js';
import { paginated, skipTake } from '../../common/utils/pagination.js';
import { hashPassword } from '../../common/utils/crypto.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit-logs/audit.service.js';
import { AvailabilityService } from '../availability/availability.service.js';
import type {
  CreateStaffDto,
  StaffQueryDto,
  UpdateStaffDto,
} from './dto/staff.dto.js';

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
export class StaffService {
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
