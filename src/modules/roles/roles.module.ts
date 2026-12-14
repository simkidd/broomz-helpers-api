import { Controller, Get, Module } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RoleName } from '../../generated/prisma/client.js';
import { Roles } from '../../common/decorators/index.js';
import { ADMIN_ROLES } from '../../common/roles.js';
import { PrismaService } from '../../prisma/prisma.service.js';

@ApiTags('Roles')
@ApiBearerAuth()
@Roles(...ADMIN_ROLES)
@Controller('admin/roles')
class RolesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({ summary: 'List back-office roles' })
  list() {
    return this.prisma.role.findMany({
      where: { name: { not: RoleName.CUSTOMER } },
      orderBy: { name: 'asc' },
    });
  }
}

@Module({ controllers: [RolesController] })
export class RolesModule {}
