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
import { RoleName } from '../../generated/prisma/client.js';
import {
  CurrentUser,
  Ctx,
  Public,
  Roles,
  type AuthUser,
  type RequestContext,
} from '../../common/decorators/index.js';
import { MANAGEMENT_ROLES } from '../../common/roles.js';
import {
  ConfirmBankTransferDto,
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
  @Get('product-orders/shipping-options')
  @ApiOperation({ summary: 'List available product shipping options and prices (public)' })
  shippingOptions() {
    return this.orders.getShippingOptions();
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('product-orders')
  @ApiOperation({ summary: 'Submit a product-order request (public)' })
  create(@Body() dto: CreateProductOrderDto, @Ctx() ctx: RequestContext) {
    return this.orders.create(dto, ctx);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('product-orders/checkout')
  @ApiOperation({ summary: 'Create a product order and initialize Paystack checkout' })
  checkout(@Body() dto: CreateProductOrderDto, @Ctx() ctx: RequestContext) {
    return this.orders.checkout(dto, ctx);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('product-orders/lookup')
  @ApiOperation({ summary: 'Look up a product order by reference and contact' })
  lookup(@Body() dto: LookupProductOrderDto) {
    return this.orders.lookup(dto);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('product-orders/confirm-transfer')
  @ApiOperation({ summary: 'Confirm customer has made a bank transfer for an order' })
  confirmTransfer(
    @Body() dto: ConfirmBankTransferDto,
    @Ctx() ctx: RequestContext,
  ) {
    return this.orders.confirmTransfer(dto, ctx);
  }

  @ApiBearerAuth()
  @Roles(RoleName.CUSTOMER)
  @Get('product-orders/my')
  @ApiOperation({ summary: 'List the current customer’s product requests' })
  myList(@CurrentUser() user: AuthUser, @Query() q: ProductOrderQueryDto) {
    return this.orders.myList(user.id, q);
  }

  @ApiBearerAuth()
  @Roles(RoleName.CUSTOMER)
  @Get('product-orders/my/:reference')
  @ApiOperation({ summary: 'Get one of the current customer’s product requests' })
  myGet(
    @CurrentUser() user: AuthUser,
    @Param('reference') reference: string,
  ) {
    return this.orders.myGet(user.id, reference);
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
