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
  AddProductImageDto,
  CreateProductDto,
  ProductQueryDto,
  UpdateProductDto,
} from './dto/product.dto.js';
import { ProductsService } from './products.service.js';

@ApiTags('Products')
@Controller()
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Public()
  @Get('products')
  @ApiOperation({ summary: 'Active cleaning products (public)' })
  list(@Query() q: ProductQueryDto) {
    return this.products.list(q, true);
  }

  @Public()
  @Get('products/:slug')
  @ApiOperation({ summary: 'One active product by slug (public)' })
  get(@Param('slug') slug: string) {
    return this.products.getBySlug(slug);
  }

  @ApiBearerAuth()
  @Roles(...MANAGEMENT_ROLES)
  @Get('admin/products')
  listAdmin(@Query() q: ProductQueryDto) {
    return this.products.list(q, false);
  }

  @ApiBearerAuth()
  @Roles(...MANAGEMENT_ROLES)
  @Get('admin/products/:id')
  getAdmin(@Param('id', ParseUUIDPipe) id: string) {
    return this.products.getById(id);
  }

  @ApiBearerAuth()
  @Roles(...ADMIN_ROLES)
  @Post('admin/products')
  create(@Body() dto: CreateProductDto, @Ctx() ctx: RequestContext) {
    return this.products.create(dto, ctx);
  }

  @ApiBearerAuth()
  @Roles(...ADMIN_ROLES)
  @Patch('admin/products/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
    @Ctx() ctx: RequestContext,
  ) {
    return this.products.update(id, dto, ctx);
  }

  @ApiBearerAuth()
  @Roles(...ADMIN_ROLES)
  @Delete('admin/products/:id')
  remove(@Param('id', ParseUUIDPipe) id: string, @Ctx() ctx: RequestContext) {
    return this.products.remove(id, ctx);
  }

  @ApiBearerAuth()
  @Roles(...ADMIN_ROLES)
  @Post('admin/products/:id/images')
  @ApiOperation({
    summary: 'Attach an uploaded image URL (see POST /admin/uploads/images)',
  })
  addImage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddProductImageDto,
    @Ctx() ctx: RequestContext,
  ) {
    return this.products.addImage(id, dto, ctx);
  }

  @ApiBearerAuth()
  @Roles(...ADMIN_ROLES)
  @Delete('admin/products/:id/images/:imageId')
  removeImage(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
    @Ctx() ctx: RequestContext,
  ) {
    return this.products.removeImage(id, imageId, ctx);
  }
}
