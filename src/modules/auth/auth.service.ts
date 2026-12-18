import {
  ConflictException,
  Injectable,
  UnauthorizedException,
  BadRequestException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import { RoleName, type User, type Role } from '../../generated/prisma/client.js';
import type { Env } from '../../config/env.validation.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit-logs/audit.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  hashPassword,
  randomToken,
  sha256,
  verifyPassword,
} from '../../common/utils/crypto.js';
import type {
  AuthUser,
  RequestContext,
} from '../../common/decorators/index.js';
import type {
  RegisterCustomerDto,
  UpdateMyProfileDto,
} from './dto/auth.dto.js';

type UserWithRole = User & { role: Role };

// Used to keep login timing constant when the email does not exist.
const DUMMY_HASH =
  'scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA==$' +
  Buffer.alloc(64).toString('base64');

export interface TokenResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number; // seconds
  user: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    phone: string | null;
    role: RoleName;
  };
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<Env, true>,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private get refreshTtlMs() {
    return (
      (this.config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true }) ?? 30) *
      86_400_000
    );
  }

  private accessTtlSeconds(): number {
    const raw = this.config.get('JWT_ACCESS_TTL', { infer: true }) ?? '15m';
    const m = /^(\d+)\s*([smhd])?$/.exec(raw);
    if (!m) return 900;
    const mult = { s: 1, m: 60, h: 3600, d: 86400 }[m[2] ?? 's']!;
    return Number(m[1]) * mult;
  }

  async login(
    email: string,
    password: string,
    ctx: RequestContext,
  ): Promise<TokenResponse> {
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { role: true },
    });
    const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) {
      await this.audit.log(ctx, {
        action: 'auth.login_failed',
        entityType: 'User',
        entityId: user?.id,
        metadata: { email },
        actorLabel: 'anonymous',
      });
      throw new UnauthorizedException('Invalid email or password');
    }
    if (!user.isActive)
      throw new UnauthorizedException('This account has been deactivated');
    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });
    const tokens = await this.issueTokens(user, randomUUID(), ctx);
    await this.audit.log(
      { ...ctx, user: this.toAuthUser(user) },
      { action: 'auth.login', entityType: 'User', entityId: user.id },
    );
    return tokens;
  }

  async registerCustomer(
    dto: RegisterCustomerDto,
    ctx: RequestContext,
  ): Promise<TokenResponse> {
    const existing = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });
    if (existing)
      throw new ConflictException('An account with this email already exists');
    const role = await this.prisma.role.findUniqueOrThrow({
      where: { name: RoleName.CUSTOMER },
    });
    const [first, ...rest] = dto.fullName.split(' ');
    const user = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.create({
        data: {
          email: dto.email,
          passwordHash: await hashPassword(dto.password),
          firstName: first,
          lastName: rest.join(' '),
          phone: dto.phone,
          roleId: role.id,
        },
        include: { role: true },
      });
      await tx.customer.create({
        data: {
          userId: u.id,
          fullName: dto.fullName,
          email: dto.email,
          phone: dto.phone,
        },
      });
      return u;
    });
    await this.audit.log(
      { ...ctx, user: this.toAuthUser(user) },
      {
        action: 'auth.customer_registered',
        entityType: 'User',
        entityId: user.id,
      },
    );
    return this.issueTokens(user, randomUUID(), ctx);
  }

  /** Rotation with reuse detection: replaying an already-rotated token revokes the whole session family. */
  async refresh(rawToken: string, ctx: RequestContext): Promise<TokenResponse> {
    const tokenHash = sha256(rawToken);
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: { include: { role: true } } },
    });
    if (!stored) throw new UnauthorizedException('Invalid refresh token');

    if (stored.revokedAt) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: stored.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit.log(ctx, {
        action: 'auth.refresh_reuse_detected',
        entityType: 'User',
        entityId: stored.userId,
        actorLabel: 'system',
      });
      throw new UnauthorizedException(
        'Refresh token has already been used. Please sign in again.',
      );
    }
    if (stored.expiresAt < new Date())
      throw new UnauthorizedException('Refresh token expired');
    if (!stored.user.isActive)
      throw new UnauthorizedException('This account has been deactivated');

    const next = await this.issueTokens(stored.user, stored.familyId, ctx);
    const newHash = sha256(next.refreshToken);
    const newRow = await this.prisma.refreshToken.findUniqueOrThrow({
      where: { tokenHash: newHash },
    });
    // Conditional revoke guards against two concurrent refreshes with the same token.
    const claimed = await this.prisma.refreshToken.updateMany({
      where: { id: stored.id, revokedAt: null },
      data: { revokedAt: new Date(), replacedById: newRow.id },
    });
    if (claimed.count === 0) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: stored.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException(
        'Refresh token has already been used. Please sign in again.',
      );
    }
    return next;
  }

  async logout(rawToken: string | undefined, ctx: RequestContext) {
    if (rawToken) {
      const stored = await this.prisma.refreshToken.findUnique({
        where: { tokenHash: sha256(rawToken) },
      });
      if (stored)
        await this.prisma.refreshToken.updateMany({
          where: { familyId: stored.familyId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
    }
    await this.audit.log(ctx, {
      action: 'auth.logout',
      entityType: 'User',
      entityId: ctx.user?.id,
    });
    return { success: true };
  }

  /** Always resolves the same way so the endpoint can't be used to discover which emails have accounts. */
  async forgotPassword(email: string, ctx: RequestContext) {
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { role: true },
    });
    if (user?.isActive) {
      const token = randomToken(32);
      const ttl =
        (this.config.get('PASSWORD_RESET_TTL_MINUTES', { infer: true }) ?? 60) *
        60_000;
      await this.prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: sha256(token),
          expiresAt: new Date(Date.now() + ttl),
        },
      });
      await this.notifications.sendPasswordReset(
        {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          role: user.role.name,
        },
        token,
      );
      await this.audit.log(ctx, {
        action: 'auth.password_reset_requested',
        entityType: 'User',
        entityId: user.id,
        actorLabel: 'anonymous',
      });
    }
    return {
      message:
        'If an account exists for that email, a reset link has been sent.',
    };
  }

  async resetPassword(token: string, newPassword: string, ctx: RequestContext) {
    const row = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: sha256(token) },
    });
    if (!row || row.usedAt || row.expiresAt < new Date())
      throw new BadRequestException(
        'This reset link is invalid or has expired',
      );
    const passwordHash = await hashPassword(newPassword);
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.passwordResetToken.updateMany({
        where: { id: row.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (claimed.count === 0)
        throw new BadRequestException(
          'This reset link is invalid or has expired',
        );
      await tx.user.update({
        where: { id: row.userId },
        data: { passwordHash },
      });
      await tx.refreshToken.updateMany({
        where: { userId: row.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });
    await this.audit.log(ctx, {
      action: 'auth.password_reset_completed',
      entityType: 'User',
      entityId: row.userId,
      actorLabel: 'anonymous',
    });
    return {
      message: 'Password updated. Please sign in with your new password.',
    };
  }

  async changePassword(
    userId: string,
    current: string,
    next: string,
    ctx: RequestContext,
  ) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
    });
    if (!(await verifyPassword(current, user.passwordHash)))
      throw new BadRequestException('Current password is incorrect');
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { passwordHash: await hashPassword(next) },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    await this.audit.log(ctx, {
      action: 'auth.password_changed',
      entityType: 'User',
      entityId: userId,
    });
    return {
      message: 'Password changed. Please sign in again on your other devices.',
    };
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { role: true, staffProfile: true, customer: true },
    });
    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone,
      role: user.role.name,
      isActive: user.isActive,
      lastLoginAt: user.lastLoginAt,
      staffProfile: user.staffProfile,
      customer: user.customer,
    };
  }

  async updateMyProfile(
    userId: string,
    dto: UpdateMyProfileDto,
    ctx: RequestContext,
  ) {
    const fullName = `${dto.firstName} ${dto.lastName}`.trim();
    await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: userId },
        data: dto,
      });
      await tx.customer.upsert({
        where: { userId },
        update: {
          fullName,
          email: user.email,
          phone: dto.phone,
        },
        create: {
          userId,
          fullName,
          email: user.email,
          phone: dto.phone,
        },
      });
    });
    await this.audit.log(ctx, {
      action: 'auth.profile_updated',
      entityType: 'User',
      entityId: userId,
    });
    return this.me(userId);
  }

  private toAuthUser(u: UserWithRole): AuthUser {
    return {
      id: u.id,
      email: u.email,
      role: u.role.name,
      firstName: u.firstName,
      lastName: u.lastName,
    };
  }

  private async issueTokens(
    user: UserWithRole,
    familyId: string,
    ctx: RequestContext,
  ): Promise<TokenResponse> {
    const expiresIn = this.accessTtlSeconds();
    const accessToken = await this.jwt.signAsync(
      { sub: user.id, role: user.role.name, typ: 'access' },
      { expiresIn },
    );
    const refreshToken = randomToken(48);
    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256(refreshToken),
        familyId,
        expiresAt: new Date(Date.now() + this.refreshTtlMs),
        userAgent: ctx.userAgent?.slice(0, 300),
        ipAddress: ctx.ip,
      },
    });
    return {
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
      expiresIn,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        phone: user.phone,
        role: user.role.name,
      },
    };
  }
}
