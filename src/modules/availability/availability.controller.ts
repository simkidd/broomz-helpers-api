import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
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
import { ADMIN_ROLES, MANAGEMENT_ROLES } from '../../common/roles.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AvailabilityService } from './availability.service.js';
import {
  BlockedDatesQueryDto,
  CreateBlockedDateDto,
  OpenDaysQueryDto,
  ReplaceRulesDto,
  SlotsQueryDto,
} from './dto/availability.dto.js';

@ApiTags('Availability')
@Controller()
export class AvailabilityController {
  constructor(
    private readonly availability: AvailabilityService,
    private readonly prisma: PrismaService,
  ) {}

  private async service(id?: string, slug?: string) {
    if (!id && !slug)
      throw new BadRequestException('serviceId or serviceSlug is required');
    const s = await this.prisma.service.findFirst({
      where: {
        isActive: true,
        category: { isActive: true },
        ...(id ? { id } : { slug }),
      },
    });
    if (!s || String(s.kind) === 'PRODUCT_ORDER')
      throw new NotFoundException('Service not found');
    return s;
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('availability/slots')
  @ApiOperation({
    summary:
      'Bookable time slots for a service on a date — computed on the server from hours, blocks and existing bookings',
  })
  async slots(@Query() q: SlotsQueryDto) {
    const day = await this.availability.getDaySlots(
      this.prisma,
      await this.service(q.serviceId, q.serviceSlug),
      q.date,
    );
    const all = q.includeUnavailable === 'true';
    return {
      ...day,
      slots: all ? day.slots : day.slots.filter((s) => s.available),
    };
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get('availability/days')
  @ApiOperation({
    summary:
      'Which days in a month still have free slots (for the calendar picker)',
  })
  async days(@Query() q: OpenDaysQueryDto) {
    return this.availability.getOpenDays(
      await this.service(q.serviceId, q.serviceSlug),
      q.month,
    );
  }

  // ─── admin ───
  @ApiBearerAuth()
  @Roles(...MANAGEMENT_ROLES)
  @Get('admin/availability/business')
  @ApiOperation({ summary: 'Business-wide weekly operating hours' })
  businessRules() {
    return this.availability.listRules('BUSINESS');
  }

  @ApiBearerAuth()
  @Roles(...ADMIN_ROLES)
  @Put('admin/availability/business')
  @ApiOperation({ summary: 'Replace business-wide weekly operating hours' })
  setBusinessRules(@Body() dto: ReplaceRulesDto, @Ctx() ctx: RequestContext) {
    return this.availability.replaceRules('BUSINESS', undefined, dto, ctx);
  }

  @ApiBearerAuth()
  @Roles(...MANAGEMENT_ROLES)
  @Get('admin/availability/services/:serviceId')
  serviceRules(@Param('serviceId', ParseUUIDPipe) id: string) {
    return this.availability.listRules('SERVICE', id);
  }

  @ApiBearerAuth()
  @Roles(...ADMIN_ROLES)
  @Put('admin/availability/services/:serviceId')
  @ApiOperation({
    summary:
      'Service-specific hours (override business hours). Empty list = inherit business hours.',
  })
  setServiceRules(
    @Param('serviceId', ParseUUIDPipe) id: string,
    @Body() dto: ReplaceRulesDto,
    @Ctx() ctx: RequestContext,
  ) {
    return this.availability.replaceRules('SERVICE', id, dto, ctx);
  }

  @ApiBearerAuth()
  @Roles(...MANAGEMENT_ROLES)
  @Get('admin/availability/blocked-dates')
  blocked(@Query() q: BlockedDatesQueryDto) {
    return this.availability.listBlocked(q);
  }

  @ApiBearerAuth()
  @Roles(...MANAGEMENT_ROLES)
  @Post('admin/availability/blocked-dates')
  @ApiOperation({
    summary: 'Block a date/time range (holiday, maintenance, staff leave)',
  })
  createBlocked(@Body() dto: CreateBlockedDateDto, @Ctx() ctx: RequestContext) {
    return this.availability.createBlocked(dto, ctx);
  }

  @ApiBearerAuth()
  @Roles(...MANAGEMENT_ROLES)
  @Delete('admin/availability/blocked-dates/:id')
  deleteBlocked(
    @Param('id', ParseUUIDPipe) id: string,
    @Ctx() ctx: RequestContext,
  ) {
    return this.availability.deleteBlocked(id, ctx);
  }
}
