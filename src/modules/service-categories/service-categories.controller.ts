import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  Ctx,
  Public,
  Roles,
  type RequestContext,
} from '../../common/decorators/index.js';
import { MANAGEMENT_ROLES } from '../../common/roles.js';
import { RoleName } from '../../generated/prisma/client.js';
import { CreateCategoryDto, UpdateCategoryDto } from './dto/category.dto.js';
import { ServiceCategoriesService } from './service-categories.service.js';

@ApiTags('Service Categories')
@Controller()
export class ServiceCategoriesController {
  constructor(private readonly categories: ServiceCategoriesService) {}

  @Public()
  @Get('service-categories')
  @ApiOperation({ summary: 'Active service categories (public)' })
  listPublic() {
    return this.categories.listPublic();
  }

  @Public()
  @Get('service-categories/:slug')
  @ApiOperation({ summary: 'One active category by slug (public)' })
  getBySlug(@Param('slug') slug: string) {
    return this.categories.getBySlug(slug);
  }

  @ApiBearerAuth()
  @Roles(...MANAGEMENT_ROLES)
  @Get('admin/service-categories')
  listAdmin() {
    return this.categories.listAdmin();
  }

  @ApiBearerAuth()
  @Roles(RoleName.SUPER_ADMIN)
  @Post('admin/service-categories')
  create(@Body() dto: CreateCategoryDto, @Ctx() ctx: RequestContext) {
    return this.categories.create(dto, ctx);
  }

  @ApiBearerAuth()
  @Roles(RoleName.SUPER_ADMIN)
  @Patch('admin/service-categories/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCategoryDto,
    @Ctx() ctx: RequestContext,
  ) {
    return this.categories.update(id, dto, ctx);
  }

  @ApiBearerAuth()
  @Roles(RoleName.SUPER_ADMIN)
  @Delete('admin/service-categories/:id')
  remove(@Param('id', ParseUUIDPipe) id: string, @Ctx() ctx: RequestContext) {
    return this.categories.remove(id, ctx);
  }
}
