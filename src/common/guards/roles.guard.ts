import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { RoleName } from '../../generated/prisma/client.js';
import { IS_PUBLIC_KEY, ROLES_KEY, type AuthUser } from '../decorators/index.js';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    const roles = this.reflector.getAllAndOverride<RoleName[] | undefined>(ROLES_KEY, targets);
    if (!roles || roles.length === 0) return true;

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets);
    const user = context.switchToHttp().getRequest<{ user?: AuthUser }>().user;
    if (!user) {
      if (isPublic) return true;
      throw new UnauthorizedException('Authentication required');
    }
    if (!roles.includes(user.role)) throw new ForbiddenException('You do not have permission to perform this action');
    return true;
  }
}
