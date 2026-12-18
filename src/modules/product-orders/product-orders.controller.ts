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
import { Throttle } from '@nestjs/throttler';
import {
  Ctx,
  Public,
  Roles,
  type RequestContext,
} from '../../common/decorators/index.js';
import { MANAGEMENT_ROLES } from '../../common/roles.js';
import {
  CreateProductOrderDto,
  LookupProductOrderDto,
  ProductOrderQueryDto,
  UpdateProductOrderDto,
} from './dto/product-order.dto.js';
import { ProductOrdersService } from './product-orders.service.js';

@ApiTags('Product orders')
@Controller()
export class ProductOrdersController {
  constructor(private readonly orders: ProductOrdersService) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('product-orders')
  @ApiOperation({ summary: 'Submit a product-order request (public)' })
  create(@Body() dto: CreateProductOrderDto, @Ctx() ctx: RequestContext) {
    return this.orders.create(dto, ctx);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('product-orders/lookup')
  @ApiOperation({ summary: 'Look up a product order by reference and contact' })
  lookup(@Body() dto: LookupProductOrderDto) {
    return this.orders.lookup(dto);
  }

  @ApiBearerAuth()
  @Roles(...MANAGEMENT_ROLES)
  @Get('admin/product-orders')
  list(@Query() q: ProductOrderQueryDto) {
    return this.orders.list(q);
  }

  @ApiBearerAuth()
  @Roles(...MANAGEMENT_ROLES)
  @Get('admin/product-orders/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.orders.get(id);
  }

  @ApiBearerAuth()
  @Roles(...MANAGEMENT_ROLES)
  @Patch('admin/product-orders/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductOrderDto,
    @Ctx() ctx: RequestContext,
  ) {
    return this.orders.update(id, dto, ctx);
  }
}
