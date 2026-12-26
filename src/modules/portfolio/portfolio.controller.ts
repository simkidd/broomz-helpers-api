import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  Ctx,
  Public,
  Roles,
  type RequestContext,
} from '../../common/decorators/index.js';
import { ADMIN_ROLES, MANAGEMENT_ROLES } from '../../common/roles.js';
import {
  CreatePortfolioItemDto,
  UpdatePortfolioItemDto,
} from './dto/portfolio.dto.js';
import { PortfolioService } from './portfolio.service.js';

@ApiTags('Portfolio')
@Controller()
export class PortfolioController {
  constructor(private readonly portfolio: PortfolioService) {}

  @Public()
  @Get('portfolio')
  @ApiOperation({ summary: 'Published previous jobs showcase (public)' })
  listPublic(@Query('category') category?: string) {
    return this.portfolio.listPublic(category);
  }

  @ApiBearerAuth()
  @Roles(...MANAGEMENT_ROLES)
  @Get('admin/portfolio')
  listAdmin() {
    return this.portfolio.listAdmin();
  }

  @ApiBearerAuth()
  @Roles(...ADMIN_ROLES)
  @Post('admin/portfolio')
  create(@Body() dto: CreatePortfolioItemDto, @Ctx() ctx: RequestContext) {
    return this.portfolio.create(dto, ctx);
  }

  @ApiBearerAuth()
  @Roles(...ADMIN_ROLES)
  @Patch('admin/portfolio/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePortfolioItemDto,
    @Ctx() ctx: RequestContext,
  ) {
    return this.portfolio.update(id, dto, ctx);
  }

  @ApiBearerAuth()
  @Roles(...ADMIN_ROLES)
  @Delete('admin/portfolio/:id')
  remove(@Param('id', ParseUUIDPipe) id: string, @Ctx() ctx: RequestContext) {
    return this.portfolio.remove(id, ctx);
  }
}
