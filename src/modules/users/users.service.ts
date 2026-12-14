import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { RoleName, type Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit-logs/audit.service.js';
import { hashPassword } from '../../common/utils/crypto.js';
import { orderBy } from '../../common/dto/pagination.dto.js';
import { paginated, skipTake } from '../../common/utils/pagination.js';
import { ROLE_RANK } from '../../common/roles.js';
import type { RequestContext } from '../../common/decorators/index.js';
import type {
  CreateUserDto,
  UpdateUserDto,
  UserQueryDto,
} from './dto/user.dto.js';

const SAFE_SELECT = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  phone: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  role: { select: { name: true } },
} satisfies Prisma.UserSelect;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private flatten<T extends { role: { name: RoleName } }>(u: T) {
    return { ...u, role: u.role.name };
  }

  /** Admins may only manage roles strictly below their own; only Super Admins manage Admins. */
  private assertCanManage(actorRole: RoleName, targetRole: RoleName) {
    if (targetRole === RoleName.CUSTOMER)
      throw new BadRequestException(
        'Customer accounts are managed through the customers API',
      );
    if (
      actorRole !== RoleName.SUPER_ADMIN &&
      ROLE_RANK[targetRole] >= ROLE_RANK[actorRole]
    ) {
      throw new ForbiddenException(
        'You cannot manage users at or above your own role',
      );
    }
  }

  async list(q: UserQueryDto) {
    const where: Prisma.UserWhereInput = {
      role: q.role ? { name: q.role } : { name: { not: RoleName.CUSTOMER } },
      ...(q.isActive !== undefined ? { isActive: q.isActive === 'true' } : {}),
      ...(q.search
        ? {
            OR: [
              { email: { contains: q.search, mode: 'insensitive' } },
              { firstName: { contains: q.search, mode: 'insensitive' } },
              { lastName: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: SAFE_SELECT,
        orderBy: orderBy(
          q,
          ['createdAt', 'email', 'firstName', 'lastName', 'lastLoginAt'],
          'createdAt',
        ),
        ...skipTake(q.page, q.limit),
      }),
      this.prisma.user.count({ where }),
    ]);
    return paginated(
      rows.map((r) => this.flatten(r)),
      total,
      q.page,
      q.limit,
    );
  }

  async get(id: string) {
    const u = await this.prisma.user.findUnique({
      where: { id },
      select: SAFE_SELECT,
    });
    if (!u) throw new NotFoundException('User not found');
    return this.flatten(u);
  }

  async create(dto: CreateUserDto, ctx: RequestContext) {
    this.assertCanManage(ctx.user!.role, dto.role);
    if (await this.prisma.user.findUnique({ where: { email: dto.email } }))
      throw new ConflictException('A user with this email already exists');
    const role = await this.prisma.role.findUniqueOrThrow({
      where: { name: dto.role },
    });
    const user = await this.prisma.user.create({
      data: {
        email: dto.email,
        passwordHash: await hashPassword(dto.password),
        firstName: dto.firstName,
        lastName: dto.lastName,
        phone: dto.phone,
        roleId: role.id,
      },
      select: SAFE_SELECT,
    });
    await this.audit.log(ctx, {
      action: 'user.created',
      entityType: 'User',
      entityId: user.id,
      metadata: { email: dto.email, role: dto.role },
    });
    return this.flatten(user);
  }

  async update(id: string, dto: UpdateUserDto, ctx: RequestContext) {
    const target = await this.prisma.user.findUnique({
      where: { id },
      include: { role: true },
    });
    if (!target) throw new NotFoundException('User not found');
    this.assertCanManage(ctx.user!.role, target.role.name);
    if (dto.role) this.assertCanManage(ctx.user!.role, dto.role);
    if (
      id === ctx.user!.id &&
      (dto.isActive === false || (dto.role && dto.role !== target.role.name))
    ) {
      throw new BadRequestException(
        'You cannot deactivate or change the role of your own account',
      );
    }
    if (
      target.role.name === RoleName.SUPER_ADMIN &&
      (dto.isActive === false ||
        (dto.role && dto.role !== RoleName.SUPER_ADMIN))
    ) {
      const others = await this.prisma.user.count({
        where: {
          id: { not: id },
          isActive: true,
          role: { name: RoleName.SUPER_ADMIN },
        },
      });
      if (others === 0)
        throw new BadRequestException(
          'At least one active Super Admin must remain',
        );
    }
    const { role, ...rest } = dto;
    const roleRow = role
      ? await this.prisma.role.findUniqueOrThrow({ where: { name: role } })
      : undefined;
    const user = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id },
        data: { ...rest, ...(roleRow ? { roleId: roleRow.id } : {}) },
        select: SAFE_SELECT,
      });
      if (dto.isActive === false || roleRow)
        await tx.refreshToken.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      return u;
    });
    await this.audit.log(ctx, {
      action:
        dto.isActive === false
          ? 'user.deactivated'
          : dto.isActive === true
            ? 'user.activated'
            : 'user.updated',
      entityType: 'User',
      entityId: id,
      metadata: { changes: dto },
    });
    return this.flatten(user);
  }

  async resetPassword(id: string, newPassword: string, ctx: RequestContext) {
    const target = await this.prisma.user.findUnique({
      where: { id },
      include: { role: true },
    });
    if (!target) throw new NotFoundException('User not found');
    this.assertCanManage(ctx.user!.role, target.role.name);
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id },
        data: { passwordHash: await hashPassword(newPassword) },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    await this.audit.log(ctx, {
      action: 'user.password_reset_by_admin',
      entityType: 'User',
      entityId: id,
    });
    return { message: 'Password updated and existing sessions revoked' };
  }
}
