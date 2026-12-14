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
  CreateServiceDto,
  ServiceQueryDto,
  UpdateServiceDto,
} from './dto/service.dto.js';
import { ServicesService } from './services.service.js';

@ApiTags('Services')
@Controller()
export class ServicesController {
  constructor(private readonly services: ServicesService) {}

  @Public()
  @Get('services')
  @ApiOperation({
    summary:
      'Active services (public). Filter by ?category=<slug>. Includes bookingFields for rendering the booking form.',
  })
  list(@Query() q: ServiceQueryDto) {
    return this.services.list(q, true);
  }

  @Public()
  @Get('services/:slug')
  @ApiOperation({ summary: 'One active service by slug (public)' })
  get(@Param('slug') slug: string) {
    return this.services.getBySlug(slug);
  }

  @ApiBearerAuth()
  @Roles(...MANAGEMENT_ROLES)
  @Get('admin/services')
  @ApiOperation({ summary: 'All services including inactive' })
  listAdmin(@Query() q: ServiceQueryDto) {
    return this.services.list(q, false);
  }

  @ApiBearerAuth()
  @Roles(...MANAGEMENT_ROLES)
  @Get('admin/services/:id')
  getAdmin(@Param('id', ParseUUIDPipe) id: string) {
    return this.services.getById(id);
  }

  @ApiBearerAuth()
  @Roles(...ADMIN_ROLES)
  @Post('admin/services')
  @ApiOperation({
    summary:
      'Create a service (Admin+). Prices are never preset — configure them here.',
  })
  create(@Body() dto: CreateServiceDto, @Ctx() ctx: RequestContext) {
    return this.services.create(dto, ctx);
  }

  @ApiBearerAuth()
  @Roles(...ADMIN_ROLES)
  @Patch('admin/services/:id')
  @ApiOperation({
    summary:
      'Update description, pricing, deposit, scheduling or booking requirements; set isActive to activate/deactivate',
  })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateServiceDto,
    @Ctx() ctx: RequestContext,
  ) {
    return this.services.update(id, dto, ctx);
  }

  @ApiBearerAuth()
  @Roles(...ADMIN_ROLES)
  @Delete('admin/services/:id')
  remove(@Param('id', ParseUUIDPipe) id: string, @Ctx() ctx: RequestContext) {
    return this.services.remove(id, ctx);
  }
}
