import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  registerDecorator,
  ValidationOptions,
} from 'class-validator';
import type { Request } from 'express';
import type { RoleName } from '../../generated/prisma/client.js';
import { normalizePhone, sanitizeText } from '../utils/text.js';

export const IS_PUBLIC_KEY = 'isPublic';
/** Route needs no login. If a valid bearer token is present the user is still attached to the request. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const ROLES_KEY = 'roles';
export const Roles = (...roles: RoleName[]) => SetMetadata(ROLES_KEY, roles);

export interface AuthUser {
  id: string;
  email: string;
  role: RoleName;
  firstName: string;
  lastName: string;
}

export interface RequestContext {
  user?: AuthUser;
  ip?: string;
  userAgent?: string;
  requestId?: string;
}

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser | undefined => {
    return ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>().user;
  },
);

/** Request metadata (actor, IP, user agent) handed to services for audit logging. */
export const Ctx = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): RequestContext => {
    const req = ctx
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser; id?: string }>();
    return {
      user: req.user,
      ip: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: (req.headers['x-request-id'] as string | undefined) ?? req.id,
    };
  },
);

/** Class-transformer: trim + strip tags/control chars from string inputs. */
export const Sanitize = (maxLength = 5000) =>
  Transform(({ value }) =>
    typeof value === 'string' ? sanitizeText(value, maxLength) : value,
  );

export const NormalizeEmail = () =>
  Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  );

/** Validates & normalises a phone number to E.164 (Nigerian national format accepted). */
export function IsPhone(options?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    Transform(({ value }) =>
      typeof value === 'string' ? (normalizePhone(value) ?? value) : value,
    )(object, propertyName);
    registerDecorator({
      name: 'isPhone',
      target: object.constructor,
      propertyName,
      options: {
        message: `${propertyName} must be a valid phone number (e.g. 09073158159 or +2349073158159)`,
        ...options,
      },
      validator: {
        validate: (value: unknown) =>
          typeof value === 'string' && /^\+\d{8,15}$/.test(value),
      },
    });
  };
}

export { IsNotEmpty };
