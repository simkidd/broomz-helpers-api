import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  Ctx,
  Roles,
  type RequestContext,
} from '../../common/decorators/index.js';
import { ADMIN_ROLES, MANAGEMENT_ROLES } from '../../common/roles.js';
import { AvailabilityService } from '../availability/availability.service.js';
import {
  CreateBlockedDateDto,
  ReplaceRulesDto,
} from '../availability/dto/availability.dto.js';
import {
  CreateStaffDto,
  StaffQueryDto,
  UpdateStaffDto,
} from './dto/staff.dto.js';
import { StaffService } from './staff.service.js';

@ApiTags('Staff')
@ApiBearerAuth()
@Roles(...MANAGEMENT_ROLES)
@Controller('admin/staff')
export class StaffController {
  constructor(
    private readonly staff: StaffService,
    private readonly availability: AvailabilityService,
  ) {}

  @Get()
  list(@Query() q: StaffQueryDto) {
    return this.staff.list(q);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.staff.get(id);
  }

  @Post()
  @Roles(...ADMIN_ROLES)
  @ApiOperation({ summary: 'Create a staff account + profile (Admin+)' })
  create(@Body() dto: CreateStaffDto, @Ctx() ctx: RequestContext) {
    return this.staff.create(dto, ctx);
  }

  @Patch(':id')
  @Roles(...ADMIN_ROLES)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateStaffDto,
    @Ctx() ctx: RequestContext,
  ) {
    return this.staff.update(id, dto, ctx);
  }

  @Get(':id/schedule')
  @ApiOperation({
    summary:
      'Active assignments for a staff member (optional ?from=&to= YYYY-MM-DD)',
  })
  schedule(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.staff.schedule(id, from, to);
  }

  @Get(':id/availability')
  @ApiOperation({ summary: 'Working days/hours and blocked dates' })
  availabilityOf(@Param('id', ParseUUIDPipe) id: string) {
    return this.staff.availabilityOf(id);
  }

  @Put(':id/availability')
  @ApiOperation({
    summary:
      'Replace weekly working days/hours. Empty list = follows business hours.',
  })
  setAvailability(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReplaceRulesDto,
    @Ctx() ctx: RequestContext,
  ) {
    return this.availability.replaceRules('STAFF', id, dto, ctx);
  }

  @Post(':id/blocked-dates')
  @ApiOperation({ summary: 'Block a day/time (leave, training)' })
  block(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: Omit<CreateBlockedDateDto, 'scope' | 'staffProfileId'>,
    @Ctx() ctx: RequestContext,
  ) {
    return this.availability.createBlocked(
      { ...(dto as CreateBlockedDateDto), scope: 'STAFF', staffProfileId: id },
      ctx,
    );
  }
}
