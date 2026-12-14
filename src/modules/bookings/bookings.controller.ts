import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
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
import { MANAGEMENT_ROLES, STAFF_ROLES } from '../../common/roles.js';
import { BookingsService } from './bookings.service.js';
import {
  AddNoteDto,
  ApproveBookingDto,
  AssignStaffDto,
  BookingQueryDto,
  CancelBookingDto,
  ClaimBookingDto,
  CreateBookingDto,
  CustomerCancelDto,
  CustomerRescheduleDto,
  LookupDto,
  RejectBookingDto,
  RescheduleBookingDto,
  SetStatusDto,
} from './dto/booking.dto.js';

@ApiTags('Bookings (customer)')
@Controller('bookings')
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post()
  @ApiOperation({
    summary:
      'Submit a booking request (guest or signed-in customer). Returns the booking reference.',
  })
  create(@Body() dto: CreateBookingDto, @Ctx() ctx: RequestContext) {
    return this.bookings.create(dto, ctx);
  }

  @Public()
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @HttpCode(200)
  @Post('lookup')
  @ApiOperation({
    summary:
      'Look up a booking with its reference + the phone/email used (guest tracking)',
  })
  lookup(@Body() dto: LookupDto) {
    return this.bookings.lookupPublic(dto.reference, dto.contact);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  @Post('cancel')
  @ApiOperation({
    summary:
      'Cancel a booking (reference + contact). Refunds are handled by the business.',
  })
  cancel(@Body() dto: CustomerCancelDto, @Ctx() ctx: RequestContext) {
    return this.bookings.customerCancel(
      dto.reference,
      dto.contact,
      dto.reason,
      ctx,
    );
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  @Post('reschedule')
  @ApiOperation({
    summary: 'Move a booking to another available slot (reference + contact)',
  })
  reschedule(@Body() dto: CustomerRescheduleDto, @Ctx() ctx: RequestContext) {
    return this.bookings.customerReschedule(
      dto.reference,
      dto.contact,
      dto.scheduledStart,
      dto.reason,
      ctx,
    );
  }

  @ApiBearerAuth()
  @Roles(RoleName.CUSTOMER)
  @Get('my')
  @ApiOperation({ summary: 'Booking history of the signed-in customer' })
  mine(@CurrentUser() user: AuthUser, @Query() q: BookingQueryDto) {
    return this.bookings.listMine(user, q);
  }

  @ApiBearerAuth()
  @Roles(RoleName.CUSTOMER)
  @Get('my/:reference')
  mineOne(
    @CurrentUser() user: AuthUser,
    @Param('reference') reference: string,
  ) {
    return this.bookings.getMine(user, reference);
  }

  @ApiBearerAuth()
  @Roles(RoleName.CUSTOMER)
  @HttpCode(200)
  @Post('claim')
  @ApiOperation({
    summary:
      'Add an earlier guest booking to your account (reference + contact used on the booking)',
  })
  claim(
    @CurrentUser() user: AuthUser,
    @Body() dto: ClaimBookingDto,
    @Ctx() ctx: RequestContext,
  ) {
    return this.bookings.claim(user, dto.reference, dto.contact, ctx);
  }
}

@ApiTags('Bookings (admin)')
@ApiBearerAuth()
@Roles(...STAFF_ROLES)
@Controller('admin/bookings')
export class AdminBookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get()
  @ApiOperation({
    summary:
      'List bookings (search, filter by status/service/date/staff, sort, paginate). Field staff see only their own.',
  })
  list(@Query() q: BookingQueryDto, @CurrentUser() user: AuthUser) {
    return this.bookings.list(q, user);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Booking detail: history, notes, assignments, payments',
  })
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.bookings.getAdmin(id, user);
  }

  @Get(':id/history')
  @Roles(...MANAGEMENT_ROLES)
  history(@Param('id', ParseUUIDPipe) id: string) {
    return this.bookings.history(id);
  }

  @Post(':id/status')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Move to UNDER_REVIEW, AWAITING_QUOTE, IN_PROGRESS or COMPLETED',
  })
  setStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetStatusDto,
    @CurrentUser() user: AuthUser,
    @Ctx() ctx: RequestContext,
  ) {
    return this.bookings.setStatus(id, dto.status, dto.note, user, ctx);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @Roles(...MANAGEMENT_ROLES)
  @ApiOperation({
    summary:
      'Approve; set quotation / deposit; customer is sent a payment request (or confirmed if no payment needed)',
  })
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveBookingDto,
    @CurrentUser() user: AuthUser,
    @Ctx() ctx: RequestContext,
  ) {
    return this.bookings.approve(id, dto, user, ctx);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @Roles(...MANAGEMENT_ROLES)
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectBookingDto,
    @CurrentUser() user: AuthUser,
    @Ctx() ctx: RequestContext,
  ) {
    return this.bookings.reject(id, dto.reason, user, ctx);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @Roles(...MANAGEMENT_ROLES)
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelBookingDto,
    @CurrentUser() user: AuthUser,
    @Ctx() ctx: RequestContext,
  ) {
    return this.bookings.cancel(id, dto.reason, user, ctx);
  }

  @Post(':id/reschedule')
  @HttpCode(200)
  @Roles(...MANAGEMENT_ROLES)
  reschedule(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RescheduleBookingDto,
    @CurrentUser() user: AuthUser,
    @Ctx() ctx: RequestContext,
  ) {
    return this.bookings.reschedule(
      id,
      new Date(dto.scheduledStart),
      dto.reason,
      user,
      ctx,
    );
  }

  @Post(':id/assign')
  @HttpCode(200)
  @Roles(...MANAGEMENT_ROLES)
  assign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignStaffDto,
    @CurrentUser() user: AuthUser,
    @Ctx() ctx: RequestContext,
  ) {
    return this.bookings.assign(id, dto.staffProfileIds, user, ctx);
  }

  @Post(':id/unassign/:assignmentId')
  @HttpCode(200)
  @Roles(...MANAGEMENT_ROLES)
  unassign(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('assignmentId', ParseUUIDPipe) assignmentId: string,
    @CurrentUser() user: AuthUser,
    @Ctx() ctx: RequestContext,
  ) {
    return this.bookings.unassign(id, assignmentId, user, ctx);
  }

  @Post(':id/notes')
  @Roles(...MANAGEMENT_ROLES)
  @ApiOperation({ summary: 'Add an internal note (never shown to customers)' })
  addNote(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddNoteDto,
    @CurrentUser() user: AuthUser,
    @Ctx() ctx: RequestContext,
  ) {
    return this.bookings.addNote(id, dto.body, user, ctx);
  }
}
