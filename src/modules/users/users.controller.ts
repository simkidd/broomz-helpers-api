import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Ctx, Roles, type RequestContext } from '../../common/decorators/index.js';
import { RoleName } from '../../generated/prisma/client.js';
import {
  AdminResetPasswordDto,
  CreateUserDto,
  UpdateUserDto,
  UserQueryDto,
} from './dto/user.dto.js';
import { UsersService } from './users.service.js';

@ApiTags('Users')
@ApiBearerAuth()
@Roles(RoleName.SUPER_ADMIN)
@Controller('admin/users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @ApiOperation({ summary: 'List back-office users' })
  list(@Query() q: UserQueryDto) {
    return this.users.list(q);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a user' })
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.get(id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a back-office user' })
  create(@Body() dto: CreateUserDto, @Ctx() ctx: RequestContext) {
    return this.users.create(dto, ctx);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Update a user; set isActive to activate/deactivate',
  })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserDto,
    @Ctx() ctx: RequestContext,
  ) {
    return this.users.update(id, dto, ctx);
  }

  @Post(':id/reset-password')
  @ApiOperation({
    summary: 'Set a new password for a user and revoke their sessions',
  })
  reset(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdminResetPasswordDto,
    @Ctx() ctx: RequestContext,
  ) {
    return this.users.resetPassword(id, dto.newPassword, ctx);
  }
}
